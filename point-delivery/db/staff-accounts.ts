import type { Database } from "./contracts";

export type StaffAccount = { id: string; name: string; username: string; active: boolean; mustChangePassword: boolean };
export async function listStaffAccounts(db: Database): Promise<StaffAccount[]> {
  const { results } = await db.prepare(`SELECT u.id,u.name,u.username,a.active,a.must_change_password FROM admin_access a JOIN auth_user u ON u.id=a.user_id WHERE a.role='staff' ORDER BY u.name,u.id`).all<{ id: string; name: string; username: string; active: number; must_change_password: number }>();
  return results.map(u => ({ id: u.id, name: u.name, username: u.username, active: Boolean(u.active), mustChangePassword: Boolean(u.must_change_password) }));
}
export async function createStaffAccount(db: Database, profile: { name: string; username: string }, passwordHash: string) {
  const id = crypto.randomUUID();
  await db.batch([
    db.prepare(`INSERT INTO auth_user(id,name,email,"emailVerified",username,"displayUsername") VALUES(?,?,?,false,?,?)`).bind(id, profile.name, `${id}@funcionario.point.local`, profile.username, profile.username),
    db.prepare(`INSERT INTO auth_account(id,"accountId","providerId","userId",password,"updatedAt") VALUES(?,?,'credential',?,?,CURRENT_TIMESTAMP)`).bind(crypto.randomUUID(), id, id, passwordHash),
    db.prepare(`INSERT INTO admin_access(user_id,role,active,must_change_password) VALUES(?,'staff',1,1)`).bind(id),
  ]);
  return id;
}
export async function setStaffActive(db: Database, id: string, active: boolean) {
  const result = await db.prepare(`WITH changed AS (
    UPDATE admin_access SET active=? WHERE user_id=? AND role='staff' RETURNING user_id
  ), sessions AS (DELETE FROM auth_session WHERE "userId" IN (SELECT user_id FROM changed)),
  devices AS (DELETE FROM push_subscriptions WHERE user_id IN (SELECT user_id FROM changed))
  SELECT user_id FROM changed`).bind(active ? 1 : 0, id).first();
  if (!result) throw new Error("Funcionário não encontrado.");
}
