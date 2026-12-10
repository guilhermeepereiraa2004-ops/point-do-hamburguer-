import type { Catalog, StockShortage } from "../domain/menu";

export class CustomerApiError extends Error {}

async function readJson(response: Response, fallback: string): Promise<Record<string, unknown>> {
  const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (response.redirected || response.status >= 500 || type !== "application/json") throw new CustomerApiError(fallback);
  const body: unknown = await response.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new CustomerApiError(fallback);
  return body as Record<string, unknown>;
}

export const orderConnectionMessage = "Não foi possível confirmar seu pedido. Sua seleção foi mantida. Tente novamente para conferir a confirmação, sem duplicar o pedido.";
export async function readOrderResponse(response: Response) {
  const body = await readJson(response, orderConnectionMessage);
  if (response.ok && (typeof body.code !== "string" || !body.code.trim() || typeof body.trackingUrl !== "string" || !body.trackingUrl.trim())) {
    throw new CustomerApiError(orderConnectionMessage);
  }
  if (!response.ok && (typeof body.error !== "string" || !body.error.trim())) throw new CustomerApiError(orderConnectionMessage);
  return body as { error?: string; code: string; trackingUrl?: string; shortages?: StockShortage[] };
}

export const catalogConnectionMessage = "Não foi possível carregar o cardápio. Confira sua conexão e tente novamente.";
export async function readCatalogResponse(response: Response): Promise<Catalog> {
  const body = await readJson(response, catalogConnectionMessage);
  if (!response.ok || !Array.isArray(body.ingredients) || !body.prices || typeof body.prices !== "object" || Array.isArray(body.prices) ||
    !(body.deliveryFee === null || (typeof body.deliveryFee === "number" && Number.isFinite(body.deliveryFee)))) {
    throw new CustomerApiError(catalogConnectionMessage);
  }
  return body as Catalog;
}
