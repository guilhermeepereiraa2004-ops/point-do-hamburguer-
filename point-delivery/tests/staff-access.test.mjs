import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword } from 'better-auth/crypto';
import { postgresFixture } from './postgres-fixture.mjs';
import { postgresDatabase } from '../db/postgres-adapter.ts';
import { readStaffDashboard } from '../db/staff-operations.ts';
import { createStaffAccount, listStaffAccounts, setStaffActive } from '../db/staff-accounts.ts';
import { adminAccess } from '../db/admin-access.ts';
import { createPanelApi } from '../lib/panel-api.ts';
import { createStaffApi } from '../lib/staff-api.ts';
import { reserveOrder } from '../db/order-reservation.ts';
import { claimPushDeliveries, listPushDevices, removePushDevice, savePushTarget, renamePushDevice } from '../db/push.ts';

const base = 'https://point.example';
const request = input => new Request(base + '/api/admin', { method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
const owner = { role: 'admin', mustChangePassword: false };
const staff = { role: 'staff', mustChangePassword: false };

test('Neon bigint timestamps are normalized before the employee board renders its dates', async () => {
  const timestamp = 1796922000000;
  const db = postgresDatabase({
    query: async ({ sql }) => ({ rows: sql.includes('FROM orders WHERE') ? [{
      id: 'test-order', code: 'TEST', customer: 'Teste', phone: '71900000000', address: 'Rua de teste, 1', reference: 'Teste', notes: '', status: 'recebido', createdAt: String(timestamp), burgers: '[]',
    }] : [], rowCount: sql.includes('FROM orders WHERE') ? 1 : 0 }),
    transaction: async () => { throw new Error('Read-only fixture'); },
  });
  const data = await readStaffDashboard(db);
  const order = data.orders[0];
  assert.equal(typeof order.createdAt, 'number');
  assert.equal(order.createdAt, timestamp);
  assert.equal(new Date(order.createdAt).toISOString(), new Date(timestamp).toISOString());
  assert.doesNotThrow(() => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Bahia', dateStyle: 'short', timeStyle: 'short' }).format(order.createdAt));
  assert.deepEqual(Object.keys(data).sort(), ['orders', 'role', 'stock']);
  assert.equal('total' in order, false);
});
function panel(identity = staff) {
  const calls = [];
  return { calls, api: createPanelApi({ identity: async () => identity,
    ownerData: async () => { calls.push('owner'); return { role: 'admin', finance: [{ value: 9000 }] }; },
    staffData: async () => { calls.push('staff'); return { role: 'staff', orders: [], stock: [] }; },
    status: async (...args) => { calls.push(['status', ...args]); }, catalog: async input => { calls.push(['catalog', input]); },
    history: async () => { calls.push('history'); return []; }, dispatch: () => { calls.push('dispatch'); },
  }) };
}

test('staff response uses the operational reader only, with no financial query or cached data', async () => {
  const { api, calls } = panel();
  const result = await api.GET();
  assert.equal(result.status, 200); assert.match(result.headers.get('cache-control'), /private, no-store/);
  assert.deepEqual(await result.json(), { role: 'staff', orders: [], stock: [] });
  assert.deepEqual(calls, ['staff', 'dispatch']);
});

test('staff cannot cancel, adjust quantities, control opening, view history or change prices/catalogue, even with forged role', async () => {
  const { api, calls } = panel();
  for (const input of [
    { kind: 'status', id: 'order', value: 'cancelado' }, { kind: 'status', id: 'order', value: 'recebido' },
    ...['stock', 'store-status', 'price', 'extra', 'delivery', 'accompaniment', 'featured', 'manual-finance', 'customer-history', 'create', 'unknown'].map(kind => ({ kind, id: 'item', value: true, phone: '71900000000', role: 'admin' })),
  ]) assert.equal((await api.POST(request(input))).status, 403, JSON.stringify(input));
  assert.deepEqual(calls, []);
});

test('staff may advance all operational stages and change availability, owner retains all mutations', async () => {
  const { api, calls } = panel();
  for (const value of ['preparo', 'entrega', 'concluido']) assert.equal((await api.POST(request({ kind: 'status', id: 'order', value }))).status, 200);
  assert.equal((await api.POST(request({ kind: 'availability', id: 'item', value: false }))).status, 200);
  assert.equal((await api.POST(request({ kind: 'availability', id: 'item', value: 0 }))).status, 403);
  assert.equal(calls.length, 4);
  const admin = panel(owner);
  for (const kind of ['stock', 'store-status', 'price', 'manual-finance']) assert.equal((await admin.api.POST(request({ kind, id: 'item', value: 50 }))).status, 200);
  assert.equal((await admin.api.POST(request({ kind: 'status', id: 'order', value: 'cancelado' }))).status, 200);
  assert.equal((await admin.api.GET()).status, 200); assert.ok(admin.calls.includes('owner'));
});

test('missing identity, mandatory password change and invalid role deny both API methods; CSRF is blocked', async () => {
  for (const identity of [null, { ...staff, mustChangePassword: true }, { role: 'owner-forged', mustChangePassword: false }]) {
    const { api, calls } = panel(identity);
    assert.equal((await api.GET()).status, 403);
    assert.equal((await api.POST(request({ kind: 'availability', id: 'item', value: true }))).status, 403);
    assert.deepEqual(calls, []);
  }
  const { api, calls } = panel();
  for (const origin of [null, 'https://attacker.example']) {
    const req = request({ kind: 'status', id: 'order', value: 'preparo' });
    if (origin) req.headers.set('Origin', origin); else req.headers.delete('Origin');
    assert.equal((await api.POST(req)).status, 403);
  }
  assert.equal((await api.POST(request(null))).status, 400);
  assert.deepEqual(calls, []);
});

test('database operational DTO removes every monetary field, nested burger prices, terminal orders and private snapshots', async t => {
  const db = await postgresFixture(t);
  await db.prepare("INSERT INTO ingredients(id,name,category,unit,stock,max_qty,price,featured) VALUES ('carne','Carne','Carnes','unidade',50,4,9999,1),('refri','Refrigerante','Complementos','lata',50,4,600,1)").run();
  for (const [id, status] of [['active', 'recebido'], ['done', 'concluido'], ['cancelled', 'cancelado']]) {
    await reserveOrder(db, { id, idempotencyKey: id.padEnd(20, '-'), fingerprint: 'private', code: id, customer: 'Pessoa de teste', phone: '71900000000', address: 'Rua de teste, 1', reference: 'Teste', notes: '', subtotal: 2000, deliveryFee: 400, total: 2400, paymentMethod: 'dinheiro', needsChange: 1, changeFor: 5000, createdAt: Date.now(), burgers: JSON.stringify([{ recipient: 'Teste', price: 1400, secret: 'remove', items: [{ name: 'Carne', quantity: 1, price: 1234 }] }]) }, [{ id: 'carne', name: 'Carne', quantity: 1 }, { id: 'refri', name: 'Refrigerante', quantity: 1 }]);
    if (status === 'concluido') { for (const next of ['preparo', 'entrega', 'concluido']) await db.prepare('UPDATE orders SET status=? WHERE id=?').bind(next, id).run(); }
    if (status === 'cancelado') await db.prepare('UPDATE orders SET status=? WHERE id=?').bind(status, id).run();
  }
  const data = await readStaffDashboard(db);
  assert.equal(data.role, 'staff'); assert.equal(data.orders.length, 1);
  assert.deepEqual(data.orders[0].burgers, [{ recipient: 'Teste', items: [{ name: 'Carne', quantity: 1 }] }]);
  assert.deepEqual(data.orders[0].extras, [{ name: 'Refrigerante', quantity: 1 }]);
  assert.equal(typeof data.orders[0].createdAt, 'number'); assert.equal(data.stock.length, 2);
  const serialized = JSON.stringify(data);
  for (const field of ['price', 'subtotal', 'total', 'deliveryFee', 'paymentMethod', 'changeFor', 'finance', 'fingerprint', 'secret', 'idempotency']) assert.ok(!serialized.includes('"' + field + '"'), field);
  assert.equal((await db.prepare('SELECT count(*) AS count FROM finance').first()).count, 1);
});

test('owner can create only staff; provisioning is atomic, disables sessions/devices and cannot target owner', async t => {
  const db = await postgresFixture(t, true);
  const hash = await hashPassword('TestOnlyInitialPassword!');
  const id = await createStaffAccount(db, { name: 'Caixa de teste', username: 'caixa' }, hash);
  assert.deepEqual(await adminAccess(db, id), { role: 'staff', mustChangePassword: true });
  await assert.rejects(createStaffAccount(db, { name: 'Duplicado', username: 'caixa' }, hash));
  assert.equal((await db.prepare('SELECT count(*) AS count FROM auth_user').first()).count, 1);
  assert.equal((await db.prepare('SELECT count(*) AS count FROM auth_account').first()).count, 1);
  const adminId = await createStaffAccount(db, { name: 'Proprietário de teste', username: 'owner' }, hash);
  await db.prepare("UPDATE admin_access SET role='admin',must_change_password=0 WHERE user_id=?").bind(adminId).run();
  await db.prepare('UPDATE admin_access SET must_change_password=0 WHERE user_id=?').bind(id).run();
  const keys = { p256dh: 'test', auth: 'test' };
  await savePushTarget(db, id, { endpoint: 'https://push.example/staff', keys }, 'Caixa');
  await savePushTarget(db, adminId, { endpoint: 'https://push.example/owner', keys }, 'Proprietário');
  for (const userId of [id, adminId]) await db.prepare('INSERT INTO auth_session(id,"expiresAt",token,"updatedAt","userId") VALUES(?,CURRENT_TIMESTAMP+INTERVAL \'1 day\',?,CURRENT_TIMESTAMP,?)').bind(userId, userId, userId).run();
  const devices = await listPushDevices(db, adminId);
  await removePushDevice(db, id, devices[0].id);
  await renamePushDevice(db, id, devices[0].id, 'Forbidden').catch(() => {});
  assert.equal((await listPushDevices(db, adminId))[0].label, 'Proprietário');
  await assert.rejects(setStaffActive(db, adminId, false));
  assert.equal((await db.prepare('SELECT count(*) AS count FROM auth_session').first()).count, 2);
  await setStaffActive(db, id, false);
  assert.equal(await adminAccess(db, id), null);
  assert.equal((await db.prepare('SELECT count(*) AS count FROM auth_session WHERE "userId"=?').bind(id).first()).count, 0);
  assert.equal((await listPushDevices(db, id)).length, 0);
  assert.equal((await listPushDevices(db, adminId)).length, 1);
  assert.equal((await db.prepare('SELECT count(*) AS count FROM auth_session WHERE "userId"=?').bind(adminId).first()).count, 1);
  await setStaffActive(db, id, true);
  assert.deepEqual(await adminAccess(db, id), { role: 'staff', mustChangePassword: false });
  assert.equal((await listPushDevices(db, id)).length, 0);
  const accounts = await listStaffAccounts(db);
  assert.equal(accounts.length, 1); assert.equal(accounts[0].id, id);
  assert.equal('password' in accounts[0], false); assert.equal('email' in accounts[0], false);
});

test('employee management requires owner server identity, refuses CSRF, ignores requested privilege escalation', async () => {
  let profile, storedHash, activeCalls = 0;
  const deps = { list: async () => [], create: async (p, hash) => { profile = p; storedHash = hash; return 'id'; }, active: async () => { activeCalls++; } };
  for (const identity of [null, staff, { ...owner, mustChangePassword: true }]) {
    const api = createStaffApi({ ...deps, identity: async () => identity });
    assert.equal((await api.GET()).status, 403); assert.equal((await api.POST(request({ kind: 'create', name: 'Teste', username: 'teste' }))).status, 403);
  }
  const api = createStaffApi({ ...deps, identity: async () => owner });
  const req = request({ kind: 'create', name: 'Teste', username: 'teste' }); req.headers.delete('Origin'); assert.equal((await api.POST(req)).status, 403);
  const response = await api.POST(request({ kind: 'create', name: 'Caixa', username: 'CAIXA', role: 'admin' }));
  assert.equal(response.status, 201); assert.match(response.headers.get('cache-control'), /no-store/);
  const result = await response.json(); assert.equal(result.temporaryPassword.length, 24); assert.notEqual(storedHash, result.temporaryPassword);
  assert.deepEqual(profile, { name: 'Caixa', username: 'caixa' });
  assert.equal((await api.POST(request({ kind: 'active', id: 'id', value: false }))).status, 200); assert.equal(activeCalls, 1);
  assert.equal((await api.POST(request({ kind: 'create', name: 'A', username: '../admin' }))).status, 400);
});

test('push recipients include active staff after mandatory password change and exclude deactivated staff', async t => {
  const db = await postgresFixture(t, true);
  const id = await createStaffAccount(db, { name: 'Cozinha', username: 'cozinha' }, 'test-only-hash');
  const keys = { p256dh: 'test', auth: 'test' };
  await savePushTarget(db, id, { endpoint: 'https://push.example/staff', keys });
  await reserveOrder(db, { id: 'test-order', idempotencyKey: 'test-order-key-12345678', fingerprint: 'private', code: 'TEST', customer: 'Teste', phone: '71900000000', address: 'Rua teste, 1', reference: 'Teste', notes: '', subtotal: 1400, deliveryFee: 0, total: 1400, createdAt: Date.now() }, []);
  assert.equal((await claimPushDeliveries(db)).length, 0);
  await db.prepare('UPDATE admin_access SET must_change_password=0 WHERE user_id=?').bind(id).run();
  await reserveOrder(db, { id: 'second-order', idempotencyKey: 'second-order-key-12345678', fingerprint: 'private', code: 'TEST2', customer: 'Teste', phone: '71900000000', address: 'Rua teste, 1', reference: 'Teste', notes: '', subtotal: 1400, deliveryFee: 0, total: 1400, createdAt: Date.now() }, []);
  assert.equal((await claimPushDeliveries(db)).length, 1);
  await setStaffActive(db, id, false);
  assert.equal((await claimPushDeliveries(db)).length, 0);
});
