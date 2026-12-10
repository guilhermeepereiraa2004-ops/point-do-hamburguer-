import type { Database } from "./contracts";
import { canTransition, statuses, type Status } from "../domain/menu.ts";

export async function changeOrderStatus(db: Database, id: string, next: Status) {
  if (!statuses.includes(next)) throw new Error("Status inválido.");
  const order = await db.prepare("SELECT status FROM orders WHERE id=?").bind(id).first<{ status: Status }>();
  if (!order || !canTransition(order.status, next)) throw new Error("Esta alteração de status não é permitida.");
  const result = await db.prepare("UPDATE orders SET status=? WHERE id=? AND status=?").bind(next, id, order.status).run();
  if (result.meta.changes !== 1) throw new Error("Este pedido foi atualizado em outro aparelho. Confira o status atual antes de tentar novamente.");
}
