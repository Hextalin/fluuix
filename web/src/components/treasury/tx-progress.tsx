"use client";

import type { ReactNode } from "react";
import { X } from "lucide-react";
import { reconciliationChecks, type ReconciliationCheck } from "@/lib/intercompany-api";
import { NetworkFee } from "./network-fee";
import { ReconciliationChecks } from "./reconciliation-checks";
import { StepList, type Step, type StepState } from "./step-list";
import { TxLink } from "./tx-link";

export type TxPhase = "prepare" | "sign" | "confirm" | "reconcile" | "done";

/** Everything the progress panel needs to know about one on-chain movement. */
export type TxState = {
  summary: string;
  phase: TxPhase;
  error?: { phase: TxPhase; message: string };
  reference?: string;
  hash?: string;
  estimatedFee?: bigint;
  /** Measured by the app: from the moment the wallet returned the hash until the receipt was seen. */
  confirmation?: { block: bigint; seconds: number; fee: bigint; reverted: boolean };
  checks: ReconciliationCheck[];
  settled?: "confirmed" | "reverted";
};

const seconds = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const blocks = new Intl.NumberFormat("es-AR");

function stepsFor(tx: TxState): Step[] {
  const failedAt = tx.error?.phase;
  const order: TxPhase[] = ["prepare", "sign", "confirm", "reconcile", "done"];
  const reached = (phase: TxPhase) => order.indexOf(tx.phase) > order.indexOf(phase);
  const basic = (phase: TxPhase): StepState => failedAt === phase ? "error" : reached(phase) ? "done" : tx.phase === phase && !tx.error ? "current" : "todo";
  const errorOr = (phase: TxPhase, detail: ReactNode) => failedAt === phase ? tx.error?.message : detail;

  const confirmed: StepState = failedAt === "confirm" ? "error"
    : tx.confirmation ? (tx.confirmation.reverted ? "error" : "done")
    : tx.settled ? (tx.settled === "confirmed" ? "done" : "error")
    : (tx.phase === "confirm" || tx.phase === "reconcile") && !tx.error ? "current" : "todo";
  const reconciled: StepState = failedAt === "reconcile" ? "error"
    : tx.settled ? (tx.settled === "confirmed" ? "done" : "error")
    : tx.phase === "reconcile" && !tx.error ? "current" : "todo";

  return [
    { id: "prepare", title: "Preparado", state: basic("prepare"),
      detail: errorOr("prepare", tx.reference ? <>Registrado en Fluuix con la referencia <span className="font-mono">{tx.reference.slice(0, 12)}…</span></> : "Fluuix registra las condiciones del movimiento.") },
    { id: "sign", title: "Firmado", state: basic("sign"),
      detail: errorOr("sign", reached("sign") ? "Firmado en tu wallet." : <>Firmá la transferencia en tu wallet.{tx.estimatedFee !== undefined && <> Costo de red estimado: <NetworkFee fee={tx.estimatedFee} estimated/>.</>}</>) },
    { id: "send", title: "Enviado", state: tx.hash ? "done" : "todo",
      detail: tx.hash ? <span className="inline-flex flex-wrap items-center gap-1"><TxLink hash={tx.hash} showHash/></span> : "La transacción llega a Avalanche Fuji." },
    { id: "confirm", title: "Confirmado", state: confirmed,
      detail: errorOr("confirm", tx.confirmation
        ? <>Bloque {blocks.format(tx.confirmation.block)}{tx.confirmation.reverted ? " · la transacción se revirtió" : <> · en {tx.confirmation.seconds < 0.1 ? "menos de 0,1" : seconds.format(tx.confirmation.seconds)} s</>} · <NetworkFee fee={tx.confirmation.fee}/></>
        : confirmed === "current" ? "Esperando que entre en un bloque…" : "Queda registrada en un bloque de Fuji.") },
    { id: "reconcile", title: "Conciliado", state: reconciled,
      detail: errorOr("reconcile", tx.settled === "reverted" ? "La transacción se revirtió: no se movió saldo y el registro queda como revertido."
        : <ReconciliationChecks passed={tx.checks} open={reconciled === "done"}/>) },
  ];
}

/** Progress of one on-chain movement, from the prepared record to the reconciled one. */
export function TxProgress({ tx, onClose }: { tx: TxState; onClose?: () => void }) {
  const finished = tx.phase === "done" || Boolean(tx.error);
  return <section className="rounded-xl border border-line bg-surface p-5" aria-live="polite" aria-labelledby="tx-progress-title">
    <div className="mb-4 flex items-start justify-between gap-3">
      <div>
        <span className="eyebrow">{tx.settled === "confirmed" ? "MOVIMIENTO CONCILIADO" : tx.error || tx.settled === "reverted" ? "EL MOVIMIENTO NO SE COMPLETÓ" : "MOVIMIENTO EN CURSO"}</span>
        <h2 id="tx-progress-title" className="mt-1.5 text-sm font-medium text-ink">{tx.summary}</h2>
      </div>
      {finished && onClose && <button type="button" onClick={onClose} className="grid size-7 shrink-0 place-items-center rounded-md text-moss hover:bg-tint" aria-label="Cerrar el detalle del movimiento"><X size={15}/></button>}
    </div>
    <StepList steps={stepsFor(tx)}/>
    {tx.phase === "reconcile" && tx.checks.length < reconciliationChecks.length && !tx.error && tx.settled === undefined && tx.confirmation &&
      <p className="mt-3 text-[11px] text-sage">El servidor está verificando el recibo. Si tarda, la conciliación se retoma sola la próxima vez que abras la app.</p>}
  </section>;
}

/** What happens after signing, shown before the first movement. */
export function TxExplainer() {
  const steps: Step[] = [
    { id: "prepare", title: "Preparado", state: "todo", detail: "Fluuix registra las condiciones con una referencia única FLX." },
    { id: "sign", title: "Firmado", state: "todo", detail: "Tu wallet firma la transferencia. Fluuix nunca tiene tu clave." },
    { id: "send", title: "Enviado", state: "todo", detail: "La transacción llega a Avalanche Fuji." },
    { id: "confirm", title: "Confirmado", state: "todo", detail: "Queda en un bloque. La app mide cuánto tardó." },
    { id: "reconcile", title: "Conciliado", state: "todo", detail: <ReconciliationChecks passed={[]} open/> },
  ];
  return <section className="rounded-xl border border-line bg-surface p-5" aria-labelledby="tx-explainer-title">
    <span className="eyebrow">DESPUÉS DE FIRMAR</span>
    <h2 id="tx-explainer-title" className="mt-1.5 mb-4 text-sm font-medium text-ink">Así queda documentado cada movimiento</h2>
    <StepList steps={steps} compact/>
  </section>;
}
