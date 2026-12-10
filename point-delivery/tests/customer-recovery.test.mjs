import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { CustomerApiError, catalogConnectionMessage, orderConnectionMessage, readCatalogResponse, readOrderResponse } from "../lib/customer-api-response.ts";
import { acknowledgeOrders, readAcknowledgedOrders } from "../lib/order-acknowledgements.ts";

// Run the actual hook with controlled state/network, without a DOM or a live API.
const hooks = {};
const react = `data:text/javascript,${encodeURIComponent("export const useState=(...a)=>globalThis.__catalogTest.useState(...a);export const useRef=(...a)=>globalThis.__catalogTest.useRef(...a);export const useCallback=f=>f;export const useEffect=(...a)=>globalThis.__catalogTest.useEffect(...a);")}`;
globalThis.__catalogTest = hooks;
const registration = registerHooks({ resolve(specifier, context, next) {
  if (specifier === "react" && context.parentURL?.endsWith("/components/use-catalog.ts")) return { url: react, shortCircuit: true };
  return next(specifier, context);
} });
const { useCatalog } = await import("../components/use-catalog.ts");
registration.deregister();
const catalog = { ingredients: [{ id: "carne", stock: 50 }], prices: { 3: 1400 }, deliveryFee: 400, storeOpen: true };
function setup(t, fetch) {
  const states = [], effects = [];
  Object.assign(hooks, {
    useState(initial) { const i = states.length; states.push(initial); return [initial, value => { states[i] = typeof value === "function" ? value(states[i]) : value; }]; },
    useRef: current => ({ current }), useEffect: effect => effects.push(effect),
  });
  t.mock.method(globalThis, "fetch", fetch);
  return { ...useCatalog(), states, effects };
}
const html = () => new Response("<!DOCTYPE html><title>Private server details</title>", { status: 503, headers: { "Content-Type": "text/html" } });
function setGlobal(t, name, value) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
  t.after(() => { if (previous) Object.defineProperty(globalThis, name, previous); else delete globalThis[name]; });
}

test("customer responses replace HTML, invalid JSON and invalid success bodies with a safe recovery message", async () => {
  for (const response of [html(), new Response("{", { headers: { "Content-Type": "application/json" } }), Response.json(null), Response.json({}), Response.json({ code: "ABC" }), Response.json({ error: "Private server details" }, { status: 503 })]) {
    await assert.rejects(readOrderResponse(response), error => error instanceof CustomerApiError && error.message === orderConnectionMessage);
  }
  for (const response of [html(), Response.json({}), Response.json({ ingredients: [], prices: {}, deliveryFee: "400" })]) {
    await assert.rejects(readCatalogResponse(response), error => error.message === catalogConnectionMessage);
  }
  assert.deepEqual(await readCatalogResponse(Response.json(catalog)), catalog);
});

test("checkout preserves shortages, closed-store errors and the successful confirmation", async () => {
  const shortage = { error: "Falta carne.", code: "INSUFFICIENT_STOCK", shortages: [{ id: "carne", name: "Carne", requested: 2, available: 1 }] };
  assert.deepEqual(await readOrderResponse(Response.json(shortage, { status: 409 })), shortage);
  const closed = { code: "STORE_CLOSED", error: "Hamburgueria fechada." };
  assert.deepEqual(await readOrderResponse(Response.json(closed, { status: 409 })), closed);
  const success = { code: "ABC123", trackingUrl: "/pedido/fixture#acesso=token" };
  assert.deepEqual(await readOrderResponse(Response.json(success)), success);
});

test("polling and focus cannot interrupt or starve a slow first catalog request", async t => {
  let finish, signal, calls = 0;
  const h = setup(t, async (_, options) => { calls++; signal = options.signal; return new Promise(resolve => { finish = resolve; }); });
  const first = h.loadCatalog();
  const refreshes = Array.from({ length: 10 }, () => h.loadCatalog(true));
  assert.equal(calls, 1); assert.equal(signal.aborted, false); assert.equal(h.states[1], true);
  finish(Response.json(catalog)); await Promise.all([first, ...refreshes]);
  assert.deepEqual(h.states, [catalog, false, ""]);
});

test("first-load failure remains visible with an overlapping silent refresh; retry recovers", async t => {
  let finish, calls = 0;
  const h = setup(t, async () => ++calls === 1 ? new Promise(resolve => { finish = resolve; }) : Response.json(catalog));
  const initial = h.loadCatalog(), refresh = h.loadCatalog(true);
  finish(html()); await Promise.all([initial, refresh]);
  assert.equal(h.states[0].ingredients.length, 0); assert.equal(h.states[1], false); assert.equal(h.states[2], catalogConnectionMessage);
  await h.loadCatalog(true); assert.deepEqual(h.states, [catalog, false, ""]);
  t.mock.method(globalThis, "fetch", async () => { throw new TypeError("Network offline"); });
  await h.loadCatalog(true);
  assert.deepEqual(h.states, [catalog, false, ""]); // Preserve the last valid menu.
});

test("catalog timeout permits retry and unmount prevents late updates", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const h = setup(t, async (_, { signal }) => new Promise((resolve, reject) => signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")))));
  const pending = h.loadCatalog(); t.mock.timers.tick(15000); await pending;
  assert.equal(h.states[1], false); assert.equal(h.states[2], catalogConnectionMessage);
  t.mock.method(globalThis, "fetch", async () => Response.json(catalog));
  await h.loadCatalog(); assert.deepEqual(h.states, [catalog, false, ""]);
  const target = { visibilityState: "visible", addEventListener() {}, removeEventListener() {} };
  setGlobal(t, "window", { ...target, setInterval: () => 1, clearInterval() {} });
  setGlobal(t, "document", target);
  let finish;
  t.mock.method(globalThis, "fetch", async () => new Promise(resolve => { finish = resolve; }));
  const cleanup = h.effects[0](), last = h.loadCatalog(true);
  cleanup(); const before = structuredClone(h.states);
  finish(Response.json({ ...catalog, storeOpen: false })); await last;
  assert.deepEqual(h.states, before);
});

test("acknowledging orders completes when localStorage is blocked, full or corrupt", t => {
  const storage = { getItem() { throw new DOMException("Blocked", "SecurityError"); }, setItem() { throw new DOMException("Full", "QuotaExceededError"); } };
  setGlobal(t, "localStorage", storage);
  assert.deepEqual([...readAcknowledgedOrders()], []);
  const acknowledged = new Set(["old"]);
  assert.doesNotThrow(() => acknowledgeOrders(acknowledged, ["one", "two", "one"]));
  assert.deepEqual([...acknowledged], ["old", "one", "two"]);
  let saved;
  Object.assign(storage, { getItem: () => saved, setItem: (key, value) => { assert.equal(key, "point-ack"); saved = value; } });
  acknowledgeOrders(acknowledged, ["three"]);
  assert.deepEqual([...readAcknowledgedOrders()], ["old", "one", "two", "three"]);
  for (const invalid of ["{", "null", "{}", "123"]) { saved = invalid; assert.deepEqual([...readAcknowledgedOrders()], []); }
  saved = '["one",null,2]'; assert.deepEqual([...readAcknowledgedOrders()], ["one"]);
});
