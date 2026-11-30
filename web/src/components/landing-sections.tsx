"use client";

import { useEffect, useState } from "react";
import { ArrowUpRight, Check, CircleHelp, FileSpreadsheet, Radio, ScrollText, ShieldCheck } from "lucide-react";
import { treasuryConfig } from "@/lib/config";
import { BANK_RATE_BPS, netCost } from "@/lib/net-cost";
import { snowtraceTransaction } from "@/lib/intercompany";
import { formatArgt } from "@/lib/treasury-rail";

const pesos = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });
const percent = (bps: number) => `${new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 }).format(bps / 100)}%`;

/** Net reference calculator: bank cost per hop against entering and leaving once, plus the ramp. */
export function NetCostCalculator() {
  const [volume, setVolume] = useState(50_000_000);
  const [hops, setHops] = useState(3);
  const [rampBps, setRampBps] = useState(50);
  const result = netCost({ volume, hops, rampBps });
  return <section className="savings-section wrap" id="calculadora">
    <div className="savings-copy">
      <span className="eyebrow"><span className="square-dot"/> PONÉ EL COSTO EN NÚMEROS</span>
      <h2>Mover tu propia caja<br/><span>también tiene un costo.</span></h2>
      <p>Los costos bancarios se pagan al entrar y al salir, no en cada movimiento interno. Si un mismo peso pasa por varias sociedades antes de salir del grupo, esa diferencia se acumula. Si pasa una sola vez, no hay diferencia a favor.</p>
      <a href="https://biblioteca.arca.gob.ar/dcp/DEC_C_000380_2001_03_29" target="_blank" rel="noreferrer" className="calculator-source">Ver alícuota general en ARCA <ArrowUpRight size={12}/></a>
    </div>
    <div className="calculator-panel">
      <label htmlFor="monthly-volume">¿Cuánto movés por mes entre tus empresas?</label>
      <div className="calculator-volume">{pesos.format(volume)}<span>ARS / mes</span></div>
      <input id="monthly-volume" type="range" min="1000000" max="200000000" step="1000000" value={volume} onChange={event => setVolume(Number(event.target.value))}/>
      <div className="range-labels"><span>$1 millón</span><span>$200 millones</span></div>

      <div className="mt-6 grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor="hops" className="text-[11px]">Veces que cada peso pasa entre sociedades</label>
          <div className="mt-2 mb-3 text-xl tabular-nums">{hops} {hops === 1 ? "salto" : "saltos"}</div>
          <input id="hops" type="range" min="1" max="8" step="1" value={hops} onChange={event => setHops(Number(event.target.value))}/>
        </div>
        <div>
          <label htmlFor="ramp" className="text-[11px]">Costo de entrar y salir de ARGt</label>
          <div className="mt-2 mb-3 text-xl tabular-nums">{percent(rampBps)}</div>
          <input id="ramp" type="range" min="0" max="200" step="10" value={rampBps} onChange={event => setRampBps(Number(event.target.value))}/>
          <small className="mt-2 block text-[9px] text-[#8b9d74]">Supuesto: confirmalo con tu proveedor de rampa.</small>
        </div>
      </div>

      <div className="calculator-result">
        <span>Por banco<small>{percent(BANK_RATE_BPS)} en cada uno de los {hops} {hops === 1 ? "salto" : "saltos"}</small></span>
        <strong className="text-[22px]! text-[#6d7d62]!">{pesos.format(result.bank)}</strong>
      </div>
      <div className="calculator-result mt-0! border-t-0!">
        <span>Con Treasury Rail<small>{percent(BANK_RATE_BPS)} al entrar y salir del banco, una vez, más la rampa</small></span>
        <strong className="text-[22px]! text-[#6d7d62]!">{pesos.format(result.rail)}</strong>
      </div>
      <div className="calculator-result mt-0! border-t-0!">
        <span>Diferencia de referencia por mes<small>{result.difference > 0 ? "Costo bancario de referencia de tus movimientos internos, neto de la rampa" : "Con este patrón de movimientos, el rail no baja el costo"}</small></span>
        <strong key={result.difference}>{pesos.format(result.difference)}</strong>
      </div>
      <p className="calculator-disclaimer"><CircleHelp size={13}/><span>Estimación de referencia, no ahorro fiscal garantizado. No incluye comisiones bancarias, exenciones ni pagos a cuenta. El tratamiento de cada operación debe validarse con el contador.</span></p>
    </div>
  </section>;
}

type PublicMovement = { label: string; amount: string | null; time: string | null; txHash: string };
const relative = new Intl.RelativeTimeFormat("es-AR", { numeric: "auto" });

function ago(iso: string, now: number) {
  const minutes = Math.round((Date.parse(iso) - now) / 60_000);
  if (Math.abs(minutes) < 60) return relative.format(minutes, "minute");
  const hours = Math.round(minutes / 60);
  return Math.abs(hours) < 48 ? relative.format(hours, "hour") : relative.format(Math.round(hours / 24), "day");
}

/** Real movements of the demo vault on Fuji, as evidence next to the illustration. Hidden without data. */
export function LiveActivityStrip() {
  const [data, setData] = useState<{ vault: string | null; movements: PublicMovement[]; now: number } | null>(null);
  useEffect(() => {
    if (treasuryConfig.mode !== "chain") return;
    let active = true;
    fetch("/api/publico/actividad", { cache: "no-store" })
      .then(response => response.ok ? response.json() : null)
      .then(body => { if (active && body?.movements?.length) setData({ ...body, now: Date.now() }); })
      .catch(() => { /* Without data the strip stays hidden. */ });
    return () => { active = false; };
  }, []);
  if (!data) return null;
  return <section className="wrap py-10" aria-labelledby="live-title">
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <span className="eyebrow inline-flex items-center gap-2"><Radio size={13} className="text-[#6f9a45]"/> EN VIVO EN AVALANCHE FUJI</span>
        <h2 id="live-title" className="mt-2 text-2xl font-[450] tracking-tight text-[#19352d]">Últimos movimientos del vault de la demo</h2>
      </div>
      {data.vault && <a className="inline-flex items-center gap-1.5 text-[11px] text-[#5d7a47] hover:underline" href={`${treasuryConfig.explorerUrl}/address/${data.vault}`} target="_blank" rel="noreferrer">Ver el vault en Snowtrace <ArrowUpRight size={12}/></a>}
    </div>
    <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">{data.movements.map(movement => {
      const url = snowtraceTransaction(movement.txHash, treasuryConfig.explorerUrl);
      return <li key={movement.txHash + movement.label} className="grid gap-1 rounded-lg border border-[#dfe7d3] bg-[#fafcf6] p-3.5">
        <span className="text-[10px] text-[#8b968a]">{movement.label}</span>
        <strong className="text-sm font-medium text-[#19352d] tabular-nums">{movement.amount ? `${formatArgt(movement.amount)} ${treasuryConfig.tokenSymbol}` : "—"}</strong>
        <span className="flex items-center justify-between gap-2 text-[10px] text-[#8b968a]">
          {movement.time ? ago(movement.time, data.now) : ""}
          {url && <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[#5d7a47] hover:underline">Ver tx <ArrowUpRight size={11}/></a>}
        </span>
      </li>;
    })}</ul>
    <p className="mt-3 text-[10px] text-[#8b968a]">Red de pruebas: el token es mARGt, un ERC-20 de prueba. Cualquiera puede verificar estas transacciones en el explorador.</p>
  </section>;
}

const changes = [
  ["Ejecución del agente", "Necesitaba una pestaña abierta para ejecutar al vencer el veto.", "Corre en el servidor, con la ventana de veto y los saldos revalidados antes de firmar."],
  ["Política de tesorería", "Fija en el código, solo para una operativa.", "Por operativa, guardada en la base y editable por API."],
  ["Historial del vault", "Solo lo que se registraba desde la app.", "Todos los eventos del vault, con los movimientos hechos fuera de Fluuix marcados."],
  ["Cada movimiento", "Un hash en un mensaje de texto.", "Pasos visibles, cinco chequeos de conciliación y el tiempo de confirmación medido."],
];

/** What changed since HackaTwin. Every row is something that runs today. */
export function SinceHackathon() {
  return <section className="wrap py-16" aria-labelledby="since-title">
    <span className="eyebrow"><span className="square-dot"/> DESDE HACKATWIN</span>
    <h2 id="since-title" className="mt-4 mb-8 text-[34px] leading-tight font-[450] tracking-tight text-[#19352d]">Lo que mostramos en la demo,<br/><span className="text-[#8b968a]">ahora corre de verdad.</span></h2>
    <div className="overflow-hidden rounded-xl border border-[#dfe7d3]">
      <div className="hidden grid-cols-[1fr_1.3fr_1.6fr] bg-[#edf2e4] px-5 py-3 text-[9px] tracking-[1.2px] text-[#7f9668] md:grid"><span>QUÉ</span><span>EN LA HACKATHON</span><span>HOY</span></div>
      {changes.map(([what, before, now]) => <div key={what} className="grid gap-1 border-t border-[#dfe7d3] px-5 py-4 text-[12px] first:border-t-0 md:grid-cols-[1fr_1.3fr_1.6fr] md:gap-4 md:first:border-t">
        <strong className="font-medium text-[#19352d]">{what}</strong>
        <span className="text-[#8b968a]">{before}</span>
        <span className="flex gap-2 text-[#19352d]"><Check size={14} className="mt-0.5 shrink-0 text-[#6f9a45]"/>{now}</span>
      </div>)}
    </div>
  </section>;
}

const forAccountant = [
  { icon: ScrollText, title: "Registro intercompany", text: "Cada préstamo o aporte con sus sociedades, tipo, tasa, fecha y una referencia FLX única que queda en la transacción." },
  { icon: ShieldCheck, title: "Conciliación contra la red", text: "Antes de darlo por bueno, el servidor verifica quién firmó, a qué vault fue, el monto exacto, el bloque y el evento." },
  { icon: FileSpreadsheet, title: "Export para trabajar", text: "La actividad del vault en CSV, con la referencia y el hash de cada movimiento, incluidos los hechos fuera de la app." },
];

/** The accountant decides or vetoes, so the landing says what they get. */
export function ForAccountants() {
  return <section className="wrap py-16" aria-labelledby="accountant-title">
    <div className="grid gap-10 lg:grid-cols-[1fr_1.6fr]">
      <div>
        <span className="eyebrow"><span className="square-dot"/> PARA EL CONTADOR</span>
        <h2 id="accountant-title" className="mt-4 text-[34px] leading-tight font-[450] tracking-tight text-[#19352d]">Cada movimiento,<br/><span className="text-[#8b968a]">con su respaldo.</span></h2>
        <p className="mt-4 max-w-sm text-[13px] leading-relaxed text-[#839375]">En Argentina, el intercompany es legal si está documentado como préstamo o aporte. Fluuix deja ese registro listo para revisar.</p>
      </div>
      <div className="grid gap-3">
        {forAccountant.map(item => <article key={item.title} className="flex gap-4 rounded-xl border border-[#dfe7d3] bg-[#fafcf6] p-5">
          <item.icon size={22} className="shrink-0 text-[#6f9a45]"/>
          <div><h3 className="text-[13px] font-medium text-[#19352d]">{item.title}</h3><p className="mt-1 text-[12px] leading-relaxed text-[#839375]">{item.text}</p></div>
        </article>)}
        <p className="text-[10px] text-[#8b968a]">En camino: el PDF de cada préstamo y los asientos para importar en el sistema contable.</p>
      </div>
    </div>
  </section>;
}
