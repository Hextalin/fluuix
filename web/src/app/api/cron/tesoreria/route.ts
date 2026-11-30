import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { ApiError, json, respond } from "@/lib/server/http";
import { vaultSettings } from "@/lib/server/fuji";
import { BACKGROUND_BUDGET_MS, automationEnabled, processDueRuns } from "@/lib/server/treasury-automation-service";
import { syncVaultEvents } from "@/lib/server/vault-indexer";

export const maxDuration = 300;

/** Vercel Cron manda `Authorization: Bearer <CRON_SECRET>`. Un scheduler externo tiene que mandar lo mismo. */
function authorizeCron(header: string | null) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) throw new ApiError(503, "Configurá CRON_SECRET (16 caracteres o más) para habilitar el cron.");
  const expected = Buffer.from(`Bearer ${secret}`);
  const supplied = Buffer.from(header ?? "");
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) throw new ApiError(401, "No autorizado.");
}

/**
 * Tareas de fondo: indexa los eventos del vault y lleva hasta el final las corridas de la automatización
 * que vencieron o quedaron enviadas (por ejemplo, si nadie tenía la pestaña abierta).
 */
export function GET(request: NextRequest) {
  // Leer el header primero mantiene la ruta en tiempo de request.
  const authorization = request.headers.get("authorization");
  return respond(async () => {
    authorizeCron(authorization);
    const startedAt = Date.now();
    const settings = vaultSettings();
    const indexing = await syncVaultEvents(settings, { budgetMs: 45_000 })
      .then(result => ({ ok: true as const, ...result }))
      .catch(error => ({ ok: false as const, error: error instanceof ApiError ? error.message : "No se pudieron indexar los eventos." }));
    const automation = automationEnabled(settings.vault);
    const runs = automation ? await processDueRuns(startedAt + BACKGROUND_BUDGET_MS) : [];
    return json({ indexing, automation, runs, durationMs: Date.now() - startedAt });
  });
}
