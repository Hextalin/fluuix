import { addSettlement, type Settlement } from "./treasury-view.ts";

/** Browser client for `/api/intercompany`. */
export class RequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export async function api<T>(path = "", body?: object): Promise<T> {
  const response = await fetch(`/api/intercompany${path}`, {
    cache: "no-store",
    ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
  // A route that does not exist in this version answers with an HTML 404.
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new RequestError(response.status, data.error ?? "No se pudo completar la solicitud.");
  return data as T;
}

const settlementKey = (vault: string) => `fluuix-liquidacion:${vault.toLowerCase()}`;

/** Confirmation times measured in this browser (UI-03), until the server stores them. */
export function readSettlements(vault: string): Settlement[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(settlementKey(vault)) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((item): item is Settlement =>
      typeof item?.hash === "string" && typeof item?.seconds === "number" && Number.isFinite(item.seconds)) : [];
  } catch {
    return [];
  }
}

export function saveSettlement(vault: string, entry: Settlement) {
  try {
    localStorage.setItem(settlementKey(vault), JSON.stringify(addSettlement(readSettlements(vault), entry)));
  } catch { /* Storage is optional. */ }
}
