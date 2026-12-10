import { randomBytes } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { validateStaffProfile } from "../domain/panel-access.ts";
import { hasValidRequestOrigin } from "./request-origin.ts";
import { privateJson, type PanelAccess } from "./panel-api.ts";
type Dependencies = {
  identity: () => Promise<PanelAccess | null>; list: () => Promise<unknown>;
  create: (profile: { name: string; username: string }, hash: string) => Promise<string>;
  active: (id: string, value: boolean) => Promise<void>;
};
export function createStaffApi(deps: Dependencies) {
  async function owner() { const identity = await deps.identity(); return identity?.role === "admin" && !identity.mustChangePassword; }
  return {
    async GET() {
      try {
        if (!await owner()) return privateJson({ error: "Acesso exclusivo do proprietário." }, 403);
        return privateJson({ employees: await deps.list() });
      } catch { return privateJson({ error: "Não foi possível carregar os funcionários." }, 503); }
    },
    async POST(request: Request) {
      try { if (!await owner()) return privateJson({ error: "Acesso exclusivo do proprietário." }, 403); }
      catch { return privateJson({ error: "Não foi possível verificar o acesso." }, 503); }
      if (!hasValidRequestOrigin(request, { allowMissing: false })) return privateJson({ error: "Origem inválida." }, 403);
      if (Number(request.headers.get("content-length") || 0) > 4096) return privateJson({ error: "Solicitação muito grande." }, 413);
      let input: Record<string, unknown>;
      try { input = await request.json(); } catch { return privateJson({ error: "Solicitação inválida." }, 400); }
      if (!input || typeof input !== "object" || Array.isArray(input)) return privateJson({ error: "Solicitação inválida." }, 400);
      if (input.kind === "create") {
        let profile: { name: string; username: string };
        try { profile = validateStaffProfile(input); } catch (e) { return privateJson({ error: (e as Error).message }, 400); }
        try {
          const password = randomBytes(18).toString("base64url");
          await deps.create(profile, await hashPassword(password));
          return privateJson({ ok: true, username: profile.username, temporaryPassword: password }, 201);
        } catch { return privateJson({ error: "Não foi possível criar a conta. Confira se o usuário já está cadastrado." }, 409); }
      }
      if (input.kind === "active" && typeof input.id === "string" && input.id.length > 0 && input.id.length <= 128 && typeof input.value === "boolean") {
        try { await deps.active(input.id, input.value); return privateJson({ ok: true }); }
        catch { return privateJson({ error: "Não foi possível alterar esse funcionário." }, 400); }
      }
      return privateJson({ error: "Operação inválida." }, 400);
    },
  };
}
