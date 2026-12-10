import type { Order, Status } from "./menu";

export type PanelRole = "admin" | "staff";
export const isPanelRole = (value: unknown): value is PanelRole => value === "admin" || value === "staff";
export const staffSections = ["pedidos", "estoque", "notificacoes"] as const;
export type StaffSection = typeof staffSections[number];
export const isStaffSection = (value: string): value is StaffSection => staffSections.some(section => section === value);

export function canMutatePanel(role: unknown, input: Record<string, unknown>) {
  if (role === "admin") return true;
  if (role !== "staff") return false;
  if (input.kind === "status") return ["preparo", "entrega", "concluido"].includes(String(input.value));
  return input.kind === "availability" && typeof input.value === "boolean";
}

export type OperationalBurger = { recipient?: string; items: Order["items"] };
export type OperationalOrder = Pick<Order, "id" | "code" | "customer" | "phone" | "address" | "reference" | "notes" | "createdAt" | "items"> & {
  status: Status; burgers: OperationalBurger[]; extras: Order["items"];
};
export type StaffStockItem = { id: string; name: string; category: string; unit: string; stock: number; lowStock: number; active: boolean };
export type StaffDashboard = { role: "staff"; orders: OperationalOrder[]; stock: StaffStockItem[] };

export function operationalBurgers(value: string): OperationalBurger[] {
  const decoded = JSON.parse(value);
  if (!Array.isArray(decoded)) return [];
  return decoded.map(burger => ({
    ...(typeof burger?.recipient === "string" ? { recipient: burger.recipient } : {}),
    items: Array.isArray(burger?.items) ? burger.items.map((item: { name: string; quantity: number }) => ({ name: item.name, quantity: item.quantity })) : [],
  }));
}

export function validateStaffProfile(input: Record<string, unknown>) {
  if (typeof input.name !== "string" || input.name.trim().length < 2 || input.name.trim().length > 100 || /[\u0000-\u001f]/.test(input.name)) throw new Error("Informe o nome do funcionário, de 2 a 100 caracteres.");
  if (typeof input.username !== "string" || !/^[a-z0-9][a-z0-9._-]{2,39}$/.test(input.username.trim().toLowerCase())) throw new Error("O usuário deve ter de 3 a 40 caracteres: letras, números, ponto, traço ou sublinhado.");
  return { name: input.name.trim(), username: input.username.trim().toLowerCase() };
}
