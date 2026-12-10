"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, Check, ClipboardList, Pause, Play, X } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { AdminApiError, readAdminResponse } from "@/lib/admin-api-response";
import { isStaffSection, type StaffDashboard, type StaffSection } from "@/domain/panel-access";
import { AdminNavigation, adminSectionLabel, type AdminSection } from "./admin-navigation";
import { OrderBoard } from "./order-board";
import { useOrderSound } from "./use-order-sound";
import { PushNotifications } from "./push-notifications";
import "./availability.css";
import "./management.css";
import "./admin-design.css";
import "./admin-mobile.css";
import "./staff.css";

const descriptions: Record<StaffSection, string> = {
  pedidos: "Da chegada à entrega. Acompanhe e avance cada pedido.",
  estoque: "Consulte os saldos e pause ou libere produtos no cardápio.",
  notificacoes: "Configure a sineta e os aparelhos da sua conta.",
};

export function StaffWorkspace({ data, connected, busy, issue, notice, unseen, onAcknowledge, onMutate, onDismiss }: {
  data: StaffDashboard | null; connected: boolean; busy: boolean; issue: string | null;
  notice: { message: string; error: boolean } | null; unseen: string[];
  onAcknowledge: (ids: string[]) => void;
  onMutate: (input: Record<string, unknown>) => Promise<boolean>;
  onDismiss: () => void;
}) {
  const [tab, setTab] = useState<StaffSection>("pedidos");
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("todos");
  const heading = useRef<HTMLHeadingElement>(null);
  const sound = useOrderSound(unseen);
  function navigate(section: AdminSection) {
    if (!isStaffSection(section)) return;
    setTab(section); onDismiss();
    window.scrollTo({ top: 0, behavior: "instant" });
    requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
  }
  const normalized = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");
  const stock = (data?.stock ?? []).filter(i => normalized(i.name).includes(normalized(search.trim())) && (group === "todos" || (group === "acompanhamentos" ? i.category === "Complementos" : i.category !== "Complementos")));
  return <div className="admin-app workspace-admin staff-workspace">
    <AdminNavigation role="staff" current={tab} pending={data?.orders.length ?? 0} connected={connected} onNavigate={navigate}/>
    <main className="admin-main">
      <header className="admin-topbar">
        <span className="workspace-breadcrumb"><span className="admin-topbar-icon"><ClipboardList size={17}/></span> Operação <span className="admin-breadcrumb-divider">/</span><b>{adminSectionLabel(tab)}</b></span>
        <div className="workspace-mobile-title"><BrandLogo variant="icon" className="workspace-brand-icon" decorative eager/><span><small>Point do Hambúrguer</small><strong>{adminSectionLabel(tab)}</strong></span></div>
        <span className={connected ? "admin-status is-connected" : "admin-status"}><i/>{connected ? "Atualizado ao vivo" : "Reconectando"}</span>
      </header>
      <div className="admin-content">
        <div className="admin-page-title"><div className="eyebrow">PAINEL DO FUNCIONÁRIO</div><h1 ref={heading} tabIndex={-1}>{adminSectionLabel(tab)}</h1><p>{descriptions[tab]}</p></div>
        {issue && <div className="notice error" role="status">{issue} <a href="/sign-in">Entrar novamente</a></div>}
        {notice && <div className={`notice${notice.error ? " error" : ""}`} role="status">{notice.message}<button type="button" onClick={onDismiss} aria-label="Dispensar aviso"><X size={14}/></button></div>}
        {unseen.length > 0 && <div className="new-order-alert"><Bell size={22}/><div><strong>{unseen.length} pedido{unseen.length > 1 ? "s novos" : " novo"}!</strong><p>{sound.enabled ? "Reconheça o alerta para interromper a sineta." : "Ative a sineta em Notificações."}</p></div><button className="button primary" onClick={() => onAcknowledge(unseen)}><Check size={15}/> Estou ciente</button></div>}
        <div hidden={tab !== "notificacoes"}>
          <section className="push-settings" aria-labelledby="staff-sound-title">
            <div className="push-settings-description"><Bell size={22}/><div><h2 id="staff-sound-title">Sineta de pedidos</h2><p>Receba um aviso sonoro com o painel aberto.</p></div></div>
            <div className="push-settings-actions"><button onClick={sound.enabled ? sound.unlockSound : sound.toggleSound}>{sound.enabled ? (sound.ready ? "Testar sineta" : "Liberar som") : "Ativar sineta"}</button>{sound.enabled && <button onClick={sound.toggleSound}>Desativar sineta</button>}</div>
            {sound.enabled && <p className="push-settings-message" role="status">{sound.ready ? "Sineta ativada neste navegador." : "Toque no painel para liberar o som."}</p>}
            {sound.error && <div className="notice error" role="status">{sound.error}</div>}
          </section>
          <PushNotifications/>
        </div>
        {tab !== "notificacoes" && (!data ? <p className="loading-state">Carregando a operação…</p> : <>
          {tab === "pedidos" && <OrderBoard orders={data.orders} operational busy={busy || !connected} onAdvance={(order, status) => onMutate({ kind: "status", id: order.id, value: status })}/>}
          {tab === "estoque" && <>
            <div className="staff-stock-note">Reposições e ajustes de quantidade são feitos pelo proprietário.</div>
            <div className="stock-group-filters" role="group" aria-label="Filtrar estoque">{[["todos", "Todos"], ["ingredientes", "Ingredientes"], ["acompanhamentos", "Acompanhamentos"]].map(([id, label]) => <button type="button" key={id} aria-pressed={group === id} onClick={() => setGroup(id)}>{label}</button>)}</div>
            <label className="admin-search">Buscar produto<input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Ex.: carne, batata ou Coca-Cola"/></label>
            <div className="staff-stock-grid">{stock.map(i => <article className="staff-stock-card" key={i.id}>
              <div><h2>{i.name}</h2><small>{i.category} · {i.unit}</small></div>
              <div className="staff-stock-balance"><strong>{i.stock}</strong><span>em estoque</span><span className={`stock-tag ${!i.active ? "paused" : i.stock === 0 ? "empty" : i.stock <= i.lowStock ? "low" : ""}`}>{!i.active ? "Pausado" : i.stock === 0 ? "Sem estoque" : i.stock <= i.lowStock ? "Estoque baixo" : "Disponível"}</span></div>
              <button type="button" className="availability-action" disabled={busy || !connected} aria-label={`${i.active ? "Pausar" : "Liberar"} ${i.name}`} onClick={() => void onMutate({ kind: "availability", id: i.id, value: !i.active })}>{i.active ? <Pause size={14}/> : <Play size={14}/>} {i.active ? "Pausar no cardápio" : "Liberar no cardápio"}</button>
            </article>)}</div>
            {!stock.length && <p className="admin-search-empty">Nenhum produto encontrado.</p>}
          </>}
        </>)}
      </div>
    </main>
  </div>;
}

export default function StaffPanel() {
  const [data, setData] = useState<StaffDashboard | null>(null);
  const [issue, setIssue] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ message: string; error: boolean } | null>(null);
  const [unseen, setUnseen] = useState<string[]>([]);
  const acknowledged = useRef(new Set<string>());
  const sequence = useRef(0), applied = useRef(0), mutation = useRef(false), navigation = useRef(0);
  const load = useCallback(async () => {
    const request = ++sequence.current;
    try {
      const result = await readAdminResponse(await fetch("/api/admin", { cache: "no-store", redirect: "manual" }), "Não foi possível atualizar os pedidos.");
      if (request < applied.current) return;
      applied.current = request;
      if (result.role === "admin") { window.location.reload(); return; }
      if (result.role !== "staff" || !Array.isArray(result.orders) || !Array.isArray(result.stock)) throw new Error("Resposta inválida.");
      const next = result as StaffDashboard;
      setData(next); setIssue(null);
      setUnseen(next.orders.filter(o => o.status === "recebido" && !acknowledged.current.has(o.id)).map(o => o.id));
    } catch (error) {
      if (request < applied.current) return;
      applied.current = request;
      const denied = error instanceof AdminApiError && (error.status === 403 || error.status === 401 || error.redirected);
      if (denied) { setData(null); setUnseen([]); }
      setIssue(denied ? "Sua sessão expirou ou seu acesso foi desativado." : "Sem conexão. Tentando atualizar os pedidos…");
    }
  }, []);
  useEffect(() => {
    try { const ids = JSON.parse(localStorage.getItem("point-ack") || "[]"); if (Array.isArray(ids)) acknowledged.current = new Set(ids); } catch {}
    void load(); const timer = setInterval(() => void load(), 5000);
    const refresh = () => { if (document.visibilityState === "visible") void load(); };
    const pushed = (event: MessageEvent) => { if (event.data?.type === "POINT_NEW_ORDER") void load(); };
    window.addEventListener("online", refresh); window.addEventListener("focus", refresh); window.addEventListener("pageshow", refresh);
    document.addEventListener("visibilitychange", refresh); navigator.serviceWorker?.addEventListener("message", pushed);
    return () => { clearInterval(timer); window.removeEventListener("online", refresh); window.removeEventListener("focus", refresh); window.removeEventListener("pageshow", refresh); document.removeEventListener("visibilitychange", refresh); navigator.serviceWorker?.removeEventListener("message", pushed); };
  }, [load]);
  useEffect(() => { if (!notice || notice.error) return; const timer = setTimeout(() => setNotice(null), 5000); return () => clearTimeout(timer); }, [notice]);
  function acknowledge(ids: string[]) {
    ids.forEach(id => acknowledged.current.add(id));
    try { localStorage.setItem("point-ack", JSON.stringify([...acknowledged.current])); } catch {}
    setUnseen(current => current.filter(id => !ids.includes(id)));
  }
  async function mutate(input: Record<string, unknown>) {
    if (mutation.current) return false;
    mutation.current = true; setBusy(true); setNotice(null); const source = navigation.current;
    try {
      const result = await readAdminResponse(await fetch("/api/admin", { method: "POST", redirect: "manual", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) }), "Não foi possível confirmar a alteração.");
      if (result.ok !== true) throw new Error("Não foi possível confirmar a alteração.");
      if (input.kind === "status") acknowledge([String(input.id)]);
      await load();
      if (source === navigation.current) setNotice({ message: input.kind === "availability" ? (input.value ? "Produto liberado no cardápio." : "Produto pausado no cardápio.") : "Etapa atualizada.", error: false });
      return true;
    } catch (error) { if (source === navigation.current) setNotice({ message: error instanceof AdminApiError ? error.message : "Não foi possível confirmar a alteração.", error: true }); return false; }
    finally { mutation.current = false; setBusy(false); }
  }
  return <StaffWorkspace data={data} connected={data !== null && issue === null} busy={busy} issue={issue} notice={notice} unseen={unseen} onAcknowledge={acknowledge} onMutate={mutate} onDismiss={() => { navigation.current++; setNotice(null); }}/>;
}
