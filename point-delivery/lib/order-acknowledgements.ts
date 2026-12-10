const key = "point-ack";

export function readAcknowledgedOrders(): Set<string> {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(key) || "[]");
    return new Set(Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : []);
  } catch { return new Set(); }
}

/** Recognition works in memory even when browser storage is unavailable. */
export function acknowledgeOrders(acknowledged: Set<string>, ids: string[]) {
  ids.forEach(id => acknowledged.add(id));
  try { localStorage.setItem(key, JSON.stringify([...acknowledged])); } catch {}
}
