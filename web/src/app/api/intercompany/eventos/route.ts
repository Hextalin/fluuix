import type { NextRequest } from "next/server";
import { ApiError, json, respond } from "@/lib/server/http";
import { listVaultEvents, syncVaultEvents } from "@/lib/server/vault-indexer";
import { authorize } from "@/lib/server/wallet-session";

export const maxDuration = 60;

/** Historial de eventos del vault. Antes de responder, trae lo nuevo con un presupuesto corto. */
export function GET(request: NextRequest) {
  return respond(async () => {
    const access = await authorize(request);
    const sync = await syncVaultEvents(access, { budgetMs: 8_000 })
      .then(result => ({ ok: true as const, ...result }))
      .catch(error => {
        if (error instanceof ApiError) throw error;
        console.error("Vault indexer failure", error instanceof Error ? error.message : "UnknownError");
        return { ok: false as const, error: "No se pudieron traer los eventos nuevos. Se muestran los guardados." };
      });
    const events = await listVaultEvents(access.vault);
    return json({ events, sync });
  });
}
