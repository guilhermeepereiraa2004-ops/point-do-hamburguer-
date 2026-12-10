"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Check, Copy, Plus, ShieldCheck, UserRound } from "lucide-react";
import { AdminApiError, readAdminResponse } from "@/lib/admin-api-response";
import { ManagementDialog } from "./management-panels";
import "./staff.css";

type Employee = { id: string; name: string; username: string; active: boolean; mustChangePassword: boolean };
export function StaffManagement() {
  const [employees, setEmployees] = useState<Employee[] | null>(null);
  const [busy, setBusy] = useState(false), [creating, setCreating] = useState(false);
  const [target, setTarget] = useState<Employee | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [credentials, setCredentials] = useState<{ username: string; temporaryPassword: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const load = useCallback(async () => {
    const result = await readAdminResponse(await fetch("/api/admin/staff", { cache: "no-store", redirect: "manual" }), "Não foi possível carregar os funcionários.");
    if (!Array.isArray(result.employees)) throw new Error("Não foi possível carregar os funcionários.");
    setEmployees(result.employees as Employee[]);
  }, []);
  useEffect(() => { void load().catch(() => setError("Não foi possível carregar os funcionários.")); }, [load]);
  function close() { setCreating(false); setTarget(null); setCredentials(null); setError(null); setCopied(false); }
  async function submit(input: Record<string, unknown>) {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      const result = await readAdminResponse(await fetch("/api/admin/staff", { method: "POST", redirect: "manual", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) }), "Não foi possível salvar o funcionário.");
      if (result.ok !== true) throw new Error("Resposta inválida.");
      if (input.kind === "create" && typeof result.username === "string" && typeof result.temporaryPassword === "string") setCredentials({ username: result.username, temporaryPassword: result.temporaryPassword });
      else { setCreating(false); setTarget(null); }
      // Keep the one-time password visible even if refreshing the list fails.
      await load().catch(() => setError("Conta salva. Reabra este módulo para atualizar a lista."));
    } catch (e) { setError(e instanceof AdminApiError ? e.message : "Não foi possível salvar o funcionário."); }
    finally { setBusy(false); }
  }
  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    void submit({ kind: "create", name: form.get("name"), username: form.get("username") });
  }
  return <>
    <section className="admin-box"><div className="admin-section-top"><div><h2>Equipe da hamburgueria</h2><p>Um acesso individual para cada funcionário.</p></div><button className="button primary" onClick={() => { close(); setCreating(true); }}><Plus size={16}/> Novo funcionário</button></div>
      <p><ShieldCheck size={16} aria-hidden="true"/> Pedidos, consulta de estoque, pausa de produtos e notificações. Sem acesso a valores ou gestão financeira.</p>
    </section>
    {error && !creating && !target && <div className="notice error" role="status">{error}</div>}
    <div className="staff-account-list">{employees === null ? <p>Carregando funcionários…</p> : !employees.length ? <p className="admin-search-empty">Nenhum funcionário cadastrado. Crie o primeiro acesso para sua equipe.</p> : employees.map(employee => <article className="staff-account-card" key={employee.id}>
      <div><h3><UserRound size={16} aria-hidden="true"/> {employee.name}</h3><p>@{employee.username} · {employee.active ? "Acesso ativo" : "Acesso desativado"}</p>{employee.mustChangePassword && <small>Troca de senha obrigatória no próximo acesso</small>}</div>
      <button type="button" disabled={busy} onClick={() => { close(); setTarget(employee); }}>{employee.active ? "Desativar acesso" : "Reativar acesso"}</button>
    </article>)}</div>
    {creating && <ManagementDialog title={credentials ? "Acesso criado" : "Novo funcionário"} busy={busy} onClose={close}>
      {credentials ? <>
        <p>Guarde os dados abaixo e entregue ao funcionário. A senha é exibida somente agora e deverá ser trocada no primeiro acesso.</p>
        <div className="staff-credentials"><label>Usuário<input value={credentials.username} readOnly autoComplete="off"/></label><label>Senha temporária<input value={credentials.temporaryPassword} readOnly autoComplete="off" spellCheck={false}/></label></div>
        <button className="button primary" onClick={async () => { try { await navigator.clipboard.writeText(`Usuário: ${credentials.username}\nSenha temporária: ${credentials.temporaryPassword}`); setCopied(true); } catch { setError("Selecione e copie os dados acima."); } }}>{copied ? <Check size={16}/> : <Copy size={16}/>} {copied ? "Dados copiados" : "Copiar acesso"}</button>
        <button className="button" onClick={close}>Concluir</button>
      </> : <form onSubmit={create}>
        <p>O funcionário poderá preparar e concluir pedidos, consultar o estoque e pausar ou liberar produtos.</p>
        <label>Nome<input name="name" minLength={2} maxLength={100} required placeholder="Ex.: Maria do caixa" autoComplete="off"/></label>
        <label>Usuário para entrar<input name="username" minLength={3} maxLength={40} pattern="[a-zA-Z0-9][a-zA-Z0-9._\-]{2,39}" autoCapitalize="none" autoComplete="off" spellCheck={false} required placeholder="Ex.: maria.caixa"/></label>
        <button className="button primary" disabled={busy}>{busy ? "Criando acesso…" : "Criar acesso de funcionário"}</button>
      </form>}
      {error && <div className="notice error" role="status">{error}</div>}
    </ManagementDialog>}
    {target && <ManagementDialog title={`${target.active ? "Desativar" : "Reativar"} acesso`} busy={busy} onClose={close}>
      <p>{target.active ? `Desativar o acesso de ${target.name}? As sessões serão encerradas e os aparelhos dessa conta deixarão de receber notificações.` : `Reativar o acesso de ${target.name}? Será necessário entrar novamente e reativar as notificações nos aparelhos.`}</p>
      {error && <div className="notice error" role="status">{error}</div>}
      <button className="button primary" disabled={busy} onClick={() => void submit({ kind: "active", id: target.id, value: !target.active })}>{busy ? "Salvando…" : target.active ? "Confirmar desativação" : "Confirmar reativação"}</button>
    </ManagementDialog>}
  </>;
}
