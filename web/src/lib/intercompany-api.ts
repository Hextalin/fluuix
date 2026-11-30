import type { IntercompanyTerms } from "./intercompany";

export type OperationStatus = "pending" | "submitted" | "confirmed" | "reverted";

export type ChainOperation = {
  id: string;
  signer: string;
  sourceId: number;
  destinationId: number;
  sourceName: string;
  destinationName: string;
  amount: string;
  terms: IntercompanyTerms;
  note: string;
  status: OperationStatus;
  txHash: `0x${string}` | null;
  createdAt: string;
  confirmedAt: string | null;
};

/** An active account of the vault, with its balance and thresholds in base units. */
export type ChainAccount = { id: number; nombre: string; saldo: string; minimo: string; objetivo: string };

export type ChainSnapshot = {
  wallet: `0x${string}`;
  vault: `0x${string}`;
  operativas: ChainAccount[];
  operations: ChainOperation[];
  /** Server-side median of the measured confirmation times (migration 005), or null. */
  settlement?: { medianMs: number; count: number } | null;
};

export const operationReference = (id: string) => `FLX:${id}`;
export const transactionHashPattern = /^0x[0-9a-fA-F]{64}$/;

/** What `confirmOperation` verifies before it marks a movement as reconciled, in the order it does it. */
export const reconciliationChecks = [
  { id: "signer", label: "La firmó la wallet que inició sesión." },
  { id: "vault", label: "Fue al vault configurado, sin enviar AVAX." },
  { id: "calldata", label: "Mueve exactamente el monto entre las operativas registradas, con la referencia FLX de esta operación." },
  { id: "block", label: "Está en un bloque posterior al despliegue del vault." },
  { id: "event", label: "El vault emitió un único evento con esa referencia." },
] as const;
export type ReconciliationCheck = (typeof reconciliationChecks)[number]["id"];

/** Checks passed for a given state of the reconciliation. */
export function passedChecks(stage: "none" | "transaction" | "reverted" | "confirmed"): ReconciliationCheck[] {
  const order = reconciliationChecks.map(check => check.id);
  const passed = { none: 0, transaction: 3, reverted: 4, confirmed: 5 }[stage];
  return order.slice(0, passed);
}

export type ConfirmationResult = { operation: ChainOperation; pending: boolean; checks: ReconciliationCheck[] };

/** Confirmation time sent by the browser with the hash, in whole milliseconds, if it is plausible (up to 10 minutes). */
export function settlementMsFrom(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 600_000 ? Math.round(value) : null;
}
