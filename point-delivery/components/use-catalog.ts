import { useCallback, useEffect, useRef, useState } from "react";
import type { Catalog } from "../domain/menu";
import { catalogConnectionMessage, readCatalogResponse } from "../lib/customer-api-response.ts";

export function useCatalog() {
  const [catalog, setCatalog] = useState<Catalog>({ ingredients: [], prices: {}, deliveryFee: null });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const request = useRef<AbortController | null>(null);
  const inFlight = useRef<Promise<void> | null>(null);
  const hasCatalog = useRef(false);
  const loadCatalog = useCallback(async (silent = false) => {
    // Polling/focus events share the active request instead of aborting a slow first load.
    if (inFlight.current && !request.current?.signal.aborted) return inFlight.current;
    if (!silent || !hasCatalog.current) setLoading(true);
    const controller = new AbortController();
    request.current = controller;
    const timeout = setTimeout(() => controller.abort(), 15000);
    const pending = (async () => {
      try {
        const response = await fetch("/api/catalog", { cache: "no-store", signal: controller.signal });
        const data = await readCatalogResponse(response);
        if (request.current === controller && !controller.signal.aborted) {
          hasCatalog.current = true;
          setCatalog(data); setLoadError("");
        }
      } catch {
        if (request.current === controller && (!silent || !hasCatalog.current)) setLoadError(catalogConnectionMessage);
      } finally {
        clearTimeout(timeout);
        if (request.current === controller) { setLoading(false); request.current = null; }
      }
    })();
    inFlight.current = pending;
    await pending;
    if (inFlight.current === pending) inFlight.current = null;
  }, []);

  useEffect(() => {
    void loadCatalog();
    const refresh = () => { if (document.visibilityState === "visible") void loadCatalog(true); };
    const timer = window.setInterval(refresh, 5000);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
      const active = request.current;
      request.current = null; inFlight.current = null;
      active?.abort();
    };
  }, [loadCatalog]);
  return { catalog, setCatalog, loading, loadError, loadCatalog };
}
