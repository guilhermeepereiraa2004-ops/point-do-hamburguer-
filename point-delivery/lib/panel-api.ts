import { canMutatePanel, isPanelRole, type PanelRole } from "../domain/panel-access.ts";
import { normalizeCustomerPhone } from "../domain/reporting.ts";
import type { Status } from "../domain/menu";
import { hasValidRequestOrigin } from "./request-origin.ts";

export type PanelAccess = { role: PanelRole; mustChangePassword: boolean };
type Dependencies = {
  identity: () => Promise<PanelAccess | null>;
  ownerData: () => Promise<unknown>; staffData: () => Promise<unknown>;
  status: (id: string, status: Status) => Promise<void>;
  catalog: (input: Record<string, unknown>) => Promise<void>;
  history: (phone: string) => Promise<unknown>; dispatch: () => void;
};
export const privateJson = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
export function createPanelApi(deps: Dependencies) {
  async function access() {
    const identity = await deps.identity();
    return identity && !identity.mustChangePassword && isPanelRole(identity.role) ? identity : null;
  }
  return {
    async GET() {
      try {
        const identity = await access();
        if (!identity) return privateJson({ error: "Acesso restrito." }, 403);
        const data = await (identity.role === "staff" ? deps.staffData() : deps.ownerData());
        deps.dispatch();
        return privateJson(data);
      } catch { return privateJson({ error: "Não foi possível carregar o painel agora." }, 503); }
    },
    async POST(request: Request) {
      let identity: PanelAccess | null;
      try { identity = await access(); } catch { return privateJson({ error: "Não foi possível verificar o acesso agora." }, 503); }
      if (!identity) return privateJson({ error: "Acesso restrito." }, 403);
      if (!hasValidRequestOrigin(request, { allowMissing: false })) return privateJson({ error: "Origem inválida." }, 403);
      if (Number(request.headers.get("content-length") || 0) > 20000) return privateJson({ error: "Solicitação muito grande." }, 413);
      try {
        const input = await request.json() as Record<string, unknown>;
        if (!input || typeof input !== "object" || Array.isArray(input)) return privateJson({ error: "Solicitação inválida." }, 400);
        if (!canMutatePanel(identity.role, input)) return privateJson({ error: "Esta ação é exclusiva do proprietário." }, 403);
        if (input.kind === "customer-history") {
          if (typeof input.phone !== "string" || input.phone.length > 20 || !/^\d{10,11}$/.test(normalizeCustomerPhone(input.phone))) return privateJson({ error: "Confira o telefone do cliente, incluindo o DDD." }, 400);
          return privateJson({ orders: await deps.history(input.phone) });
        }
        if (input.kind === "status") {
          if (typeof input.id !== "string" || !input.id || input.id.length > 128) return privateJson({ error: "Pedido inválido." }, 400);
          await deps.status(input.id, input.value as Status);
        } else await deps.catalog(input);
        return privateJson({ ok: true });
      } catch (e) { return privateJson({ error: e instanceof Error ? e.message : "Não foi possível salvar." }, 400); }
    },
  };
}
