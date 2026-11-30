import { connection } from "next/server";
import { treasuryConfig } from "@/lib/config";
import { vaultSettings } from "@/lib/server/fuji";
import { json } from "@/lib/server/http";
import { listVaultEvents } from "@/lib/server/vault-indexer";

export type PublicMovement = { label: string; amount: string | null; time: string | null; txHash: string };
type Body = { vault: string | null; movements: PublicMovement[] };

const labels: Record<string, string> = {
  TransferenciaInterna: "Movimiento intercompany",
  Rebalanceo: "Rebalanceo",
  Pago: "Pago a proveedor",
  PagoLote: "Pago en lote",
  Deposito: "Depósito",
};
const ttl = 60_000;
let cached: { body: Body; expires: number } | null = null;

/**
 * Latest movements of the demo vault for the landing page, without a session. It only returns what
 * any block explorer already shows (type, amount, time and hash): no names, notes or rates from the
 * database. Reads the indexed events without syncing, cached per server instance for a minute.
 */
export async function GET() {
  await connection();
  const empty: Body = { vault: null, movements: [] };
  if (treasuryConfig.mode !== "chain") return json(empty);
  if (cached && cached.expires > Date.now()) return json(cached.body);
  try {
    const { vault } = vaultSettings();
    const events = await listVaultEvents(vault, 50);
    const movements = events.filter(event => event.eventName && labels[event.eventName]).slice(0, 5).map(event => {
      const raw = event.args?.monto ?? event.args?.total;
      return { label: labels[event.eventName!], amount: /^\d+$/.test(String(raw)) ? String(raw) : null, time: event.blockTime, txHash: event.txHash };
    });
    const body = { vault, movements };
    cached = { body, expires: Date.now() + ttl };
    return json(body);
  } catch {
    // Without the indexer (migration 003) or the database, the landing simply hides the strip.
    return json(cached?.body ?? empty);
  }
}
