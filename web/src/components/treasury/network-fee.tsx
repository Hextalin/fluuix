"use client";

import { useEffect, useState } from "react";
import { formatArgt } from "@/lib/treasury-rail";

type Quote = { ars: number; source: string; at: string };
let quoteRequest: Promise<Quote | null> | null = null;

/** One request per page load; the server caches the quote for 15 minutes. */
function loadQuote() {
  quoteRequest ??= fetch("/api/cotizacion/avax", { cache: "no-store" })
    .then(response => response.ok ? response.json() as Promise<Quote> : null)
    .catch(() => null);
  return quoteRequest;
}

const pesos = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Below a millionth of AVAX the digits stop meaning anything to a treasurer (Fuji charges 160 wei per gas). */
const smallestShown = BigInt("1000000000000");

/**
 * Network fee in AVAX with a peso reference. On Fuji the fee is paid with test AVAX, so the peso
 * amount is what the same amount of real AVAX is worth today, not a C-Chain fee estimate.
 */
export function NetworkFee({ fee, estimated = false }: { fee: bigint; estimated?: boolean }) {
  const [quote, setQuote] = useState<Quote | null>(null);
  useEffect(() => {
    let active = true;
    void loadQuote().then(value => { if (active) setQuote(value); });
    return () => { active = false; };
  }, []);
  const tiny = fee < smallestShown;
  const ars = quote ? Number(fee) / 1e18 * quote.ars : 0;
  return <span className="tabular-nums" title={`${fee.toString()} wei`}>
    {tiny ? "menos de 0,000001" : `${estimated ? "≈ " : ""}${formatArgt(fee.toString(), 6)}`} AVAX de prueba
    {quote && <span title={`Precio de AVAX: ${pesos.format(quote.ars)} según ${quote.source}. En Fuji el gas se paga con AVAX de prueba, sin valor.`}>
      {" "}({ars < 0.01 ? "menos de $ 0,01" : `≈ ${pesos.format(ars)}`} si fuera AVAX real)
    </span>}
  </span>;
}
