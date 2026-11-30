import { connection } from "next/server";
import { json } from "@/lib/server/http";

export type AvaxQuote = { ars: number; source: string; at: string };

const ttl = 15 * 60 * 1000;
let cached: { quote: AvaxQuote; expires: number } | null = null;

/**
 * AVAX price in ARS, only to put the network fee in context. Fuji gas is paid with test AVAX,
 * so the UI labels it as a C-Chain reference. Cached per server instance for 15 minutes.
 */
export async function GET() {
  await connection();
  if (cached && cached.expires > Date.now()) return json(cached.quote);
  try {
    const response = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=avalanche-2&vs_currencies=ars", {
      cache: "no-store", headers: { accept: "application/json" }, signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) throw new Error(`CoinGecko ${response.status}`);
    const ars: unknown = (await response.json())?.["avalanche-2"]?.ars;
    if (typeof ars !== "number" || !Number.isFinite(ars) || ars <= 0) throw new Error("Invalid quote");
    const quote = { ars, source: "CoinGecko", at: new Date().toISOString() };
    cached = { quote, expires: Date.now() + ttl };
    return json(quote);
  } catch {
    // A stale quote is still a fair reference; without one the UI shows only AVAX.
    return cached ? json(cached.quote) : json({ error: "No hay cotización de AVAX disponible." }, 503);
  }
}
