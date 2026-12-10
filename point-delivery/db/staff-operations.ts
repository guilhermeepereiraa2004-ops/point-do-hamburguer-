import type { Database } from "./contracts";
import { operationalBurgers, type OperationalOrder, type StaffDashboard } from "../domain/panel-access.ts";

export async function readStaffDashboard(db: Database): Promise<StaffDashboard> {
  const [orders, lines, stock] = await Promise.all([
    db.prepare(`SELECT id,code,customer,phone,address,reference,notes,status,created_at AS "createdAt",burgers FROM orders WHERE status IN ('recebido','preparo','entrega') ORDER BY created_at DESC`).all<Omit<OperationalOrder, "items" | "extras" | "burgers" | "createdAt"> & { burgers: string; createdAt: number | string }>(),
    db.prepare(`SELECT l.order_id,l.name,l.quantity,i.category FROM order_items l JOIN orders o ON o.id=l.order_id JOIN ingredients i ON i.id=l.ingredient_id WHERE o.status IN ('recebido','preparo','entrega') ORDER BY l.id`).all<{ order_id: string; name: string; quantity: number; category: string }>(),
    db.prepare(`SELECT id,name,category,unit,stock,low_stock AS "lowStock",active FROM ingredients ORDER BY name,id`).all<{ id: string; name: string; category: string; unit: string; stock: number; lowStock: number; active: number }>(),
  ]);
  const itemsByOrder = new Map<string, typeof lines.results>();
  for (const line of lines.results) { const items = itemsByOrder.get(line.order_id) ?? []; items.push(line); itemsByOrder.set(line.order_id, items); }
  return {
    role: "staff",
    orders: orders.results.map(o => {
      const items = itemsByOrder.get(o.id) ?? [];
      return { id: o.id, code: o.code, customer: o.customer, phone: o.phone, address: o.address, reference: o.reference, notes: o.notes, status: o.status, createdAt: Number(o.createdAt),
        burgers: operationalBurgers(o.burgers), items: items.map(l => ({ name: l.name, quantity: l.quantity })), extras: items.filter(l => l.category === "Complementos").map(l => ({ name: l.name, quantity: l.quantity })) };
    }),
    stock: stock.results.map(i => ({ id: i.id, name: i.name, category: i.category, unit: i.unit, stock: i.stock, lowStock: i.lowStock, active: Boolean(i.active) })),
  };
}
