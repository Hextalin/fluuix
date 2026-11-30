import { intercompanyLabels } from "./intercompany.ts";
import type { ChainAccount, ChainOperation } from "./intercompany-api.ts";

/**
 * Pure calculations behind the group view: account health, intercompany positions, settlement
 * times and the activity and balance history rebuilt from indexed vault events.
 */

const ZERO = BigInt(0);
const HUNDRED = BigInt(100);
const DAY = 24 * 60 * 60 * 1000;

// ---------- Account health ----------

export type Health = { state: "low" | "ok" | "unset"; progress: number; minimumAt: number };

/** Balance against target (0–100) and where the minimum falls on that bar. */
export function accountHealth(account: Pick<ChainAccount, "saldo" | "minimo" | "objetivo">): Health {
  const balance = BigInt(account.saldo);
  const minimum = BigInt(account.minimo);
  const target = BigInt(account.objetivo);
  if (target === ZERO) return { state: minimum > ZERO && balance < minimum ? "low" : "unset", progress: 0, minimumAt: 0 };
  const percent = (value: bigint) => Number(value * HUNDRED / target > HUNDRED ? HUNDRED : value * HUNDRED / target);
  return { state: balance < minimum ? "low" : "ok", progress: percent(balance), minimumAt: percent(minimum) };
}

// ---------- Intercompany positions ----------

export type Counterparty = { id: number; name: string; amount: bigint };
export type Position = { net: bigint; lent: Counterparty[]; owes: Counterparty[] };

/**
 * Positions from confirmed loans: the lender has a receivable, the borrower a payable. Contributions
 * are equity, not debt, so they do not count. Without repayments in the ledger yet, every confirmed
 * loan is still outstanding.
 */
export function intercompanyPositions(operations: ChainOperation[]): Map<number, Position> {
  const pairs = new Map<string, { from: number; fromName: string; to: number; toName: string; amount: bigint }>();
  for (const op of operations) {
    if (op.status !== "confirmed" || op.terms.kind !== "loan") continue;
    const key = `${op.sourceId}>${op.destinationId}`;
    const pair = pairs.get(key) ?? { from: op.sourceId, fromName: op.sourceName, to: op.destinationId, toName: op.destinationName, amount: ZERO };
    pair.amount += BigInt(op.amount);
    pairs.set(key, pair);
  }
  const positions = new Map<number, Position>();
  const at = (id: number) => positions.get(id) ?? positions.set(id, { net: ZERO, lent: [], owes: [] }).get(id)!;
  for (const pair of pairs.values()) {
    const lender = at(pair.from);
    lender.net += pair.amount;
    lender.lent.push({ id: pair.to, name: pair.toName, amount: pair.amount });
    const borrower = at(pair.to);
    borrower.net -= pair.amount;
    borrower.owes.push({ id: pair.from, name: pair.fromName, amount: pair.amount });
  }
  const byAmount = (a: Counterparty, b: Counterparty) => a.amount > b.amount ? -1 : a.amount < b.amount ? 1 : 0;
  for (const position of positions.values()) {
    position.lent.sort(byAmount);
    position.owes.sort(byAmount);
  }
  return positions;
}

export function loanTotals(operations: ChainOperation[]) {
  const loans = operations.filter(op => op.status === "confirmed" && op.terms.kind === "loan");
  return { count: loans.length, capital: loans.reduce((sum, op) => sum + BigInt(op.amount), ZERO) };
}

// ---------- Settlement times measured in the browser ----------

export type Settlement = { hash: string; seconds: number };

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Newest first, one entry per transaction, at most `max`. */
export function addSettlement(list: Settlement[], entry: Settlement, max = 20): Settlement[] {
  if (!Number.isFinite(entry.seconds) || entry.seconds < 0) return list;
  return [entry, ...list.filter(item => item.hash !== entry.hash)].slice(0, max);
}

// ---------- Vault events ----------

/** Shape of `GET /api/intercompany/eventos` (indexer). Big integers arrive as decimal strings. */
export type VaultEventRecord = {
  blockNumber: string;
  logIndex: number;
  txHash: string;
  eventName: string | null;
  args: Record<string, unknown> | null;
  blockTime: string | null;
};

export type ActivityKind = "deposit" | "withdrawal" | "internal" | "rebalance" | "payment" | "batch" | "setup" | "other";
export type ActivityRow = {
  id: string;
  kind: ActivityKind;
  label: string;
  from: string | null;
  to: string | null;
  amount: string | null;
  time: string | null;
  txHash: string;
  /** Intercompany record that matches the FLX reference, if any. */
  operation?: ChainOperation;
  /** An internal transfer that did not go through the Fluuix register (Remix, scripts…). */
  outside: boolean;
  /** Accounts involved, to filter by company. */
  accounts: number[];
};

const short = (address: unknown) => {
  const text = String(address ?? "");
  return text.length > 12 ? `${text.slice(0, 6)}…${text.slice(-4)}` : text;
};
const num = (value: unknown) => Number(String(value));
const amount = (value: unknown) => /^\d+$/.test(String(value)) ? String(value) : null;

export function activityFromEvents(events: VaultEventRecord[], names: ReadonlyMap<number, string>, operations: ChainOperation[]): ActivityRow[] {
  const byReference = new Map(operations.map(op => [`FLX:${op.id}`, op]));
  const name = (id: unknown) => names.get(num(id)) ?? `Operativa ${String(id)}`;
  return events.map(event => {
    const args = event.args ?? {};
    const base = { id: `${event.blockNumber}:${event.logIndex}`, time: event.blockTime, txHash: event.txHash, outside: false };
    switch (event.eventName) {
      case "Deposito":
        return { ...base, kind: "deposit", label: "Depósito", from: short(args.de), to: name(args.operativa), amount: amount(args.monto), accounts: [num(args.operativa)] };
      case "Retiro":
        return { ...base, kind: "withdrawal", label: "Retiro", from: name(args.operativa), to: short(args.para), amount: amount(args.monto), accounts: [num(args.operativa)] };
      case "TransferenciaInterna": {
        const concept = String(args.concepto ?? "");
        const operation = byReference.get(concept);
        // The presenter mode (UI-06) prepares the demo scenario with "DEMO: …" transfers.
        const demoSetup = !operation && concept.startsWith("DEMO:");
        return {
          ...base, kind: "internal", label: operation ? `${intercompanyLabels[operation.terms.kind]} intercompany` : demoSetup ? "Preparación de la demo" : "Transferencia interna",
          from: name(args.desde), to: name(args.hacia), amount: amount(args.monto), operation, outside: !operation && !demoSetup,
          accounts: [num(args.desde), num(args.hacia)],
        };
      }
      case "Rebalanceo":
        return { ...base, kind: "rebalance", label: "Rebalanceo", from: name(0), to: name(args.hacia), amount: amount(args.monto), accounts: [0, num(args.hacia)] };
      case "Pago":
        return { ...base, kind: "payment", label: "Pago", from: name(args.desde), to: short(args.para), amount: amount(args.monto), accounts: [num(args.desde)] };
      case "PagoLote":
        return { ...base, kind: "batch", label: "Pago en lote", from: name(args.desde), to: `${String(args.cantidad)} destinatarios`, amount: amount(args.total), accounts: [num(args.desde)] };
      case "OperativaCreada":
        return { ...base, kind: "setup", label: "Operativa creada", from: null, to: String(args.nombre ?? name(args.id)), amount: null, accounts: [num(args.id)] };
      case "UmbralesActualizados":
        return { ...base, kind: "setup", label: "Umbrales actualizados", from: null, to: name(args.id), amount: null, accounts: [num(args.id)] };
      default:
        return { ...base, kind: event.eventName ? "setup" : "other", label: event.eventName ?? "Evento sin decodificar", from: null, to: null, amount: null, accounts: [] };
    }
  });
}

/** Effect of one event on each account balance. */
function deltas(event: VaultEventRecord): [number, bigint][] {
  const args = event.args ?? {};
  const value = (key: string) => /^\d+$/.test(String(args[key])) ? BigInt(String(args[key])) : ZERO;
  switch (event.eventName) {
    case "Deposito": return [[num(args.operativa), value("monto")]];
    case "Retiro": return [[num(args.operativa), -value("monto")]];
    case "TransferenciaInterna": return [[num(args.desde), -value("monto")], [num(args.hacia), value("monto")]];
    case "Rebalanceo": return [[0, -value("monto")], [num(args.hacia), value("monto")]];
    case "Pago": return [[num(args.desde), -value("monto")]];
    case "PagoLote": return [[num(args.desde), -value("total")]];
    default: return [];
  }
}

export type BalancePoint = { day: string; balance: bigint };

/**
 * End-of-day balance for the last `days` days, rebuilt backwards from the current balance. `account`
 * limits it to one account; without it, it is the group total (internal moves cancel out). It only
 * sees the events it gets: older days than the oldest event stay flat.
 */
export function balanceHistory(current: bigint, events: VaultEventRecord[], days: number, now: Date, account?: number): BalancePoint[] {
  const timed = events
    .filter(event => event.blockTime)
    .map(event => ({ time: Date.parse(event.blockTime!), change: deltas(event).filter(([id]) => account === undefined || id === account).reduce((sum, [, delta]) => sum + delta, ZERO) }))
    .sort((a, b) => b.time - a.time);
  const points: BalancePoint[] = [];
  let balance = current;
  let index = 0;
  const today = new Date(now);
  today.setHours(23, 59, 59, 999);
  for (let back = 0; back < days; back++) {
    const end = today.getTime() - back * DAY;
    while (index < timed.length && timed[index].time > end) balance -= timed[index++].change;
    points.push({ day: new Date(end).toISOString().slice(0, 10), balance });
  }
  return points.reverse();
}

/**
 * Days the balance lasts at the average daily outflow to third parties (payments and withdrawals) of
 * the last `window` days. Lending to another company is a decision, not a spend, so it does not count.
 */
export function cashDays(account: number, balance: bigint, events: VaultEventRecord[], now: Date, window = 30): number | null {
  const since = now.getTime() - window * DAY;
  let outflow = ZERO;
  for (const event of events) {
    if (!event.blockTime || Date.parse(event.blockTime) < since) continue;
    if (event.eventName !== "Pago" && event.eventName !== "PagoLote" && event.eventName !== "Retiro") continue;
    for (const [id, delta] of deltas(event)) if (id === account && delta < ZERO) outflow -= delta;
  }
  if (outflow === ZERO) return null;
  return Number(balance * BigInt(window) / outflow);
}

// ---------- Display ----------

const oneDecimal = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1 });
const twoDecimals = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 });
const UNIT_CENTS = BigInt("10000000000000000");

/**
 * "3,2 M", "950 mil" or "1,5": for summaries, never for the amount of a movement. Built by hand
 * because ICU builds disagree on the Spanish compact suffix ("mil" or "k").
 */
export function compactAmount(raw: string | bigint) {
  const value = BigInt(raw);
  const negative = value < ZERO;
  const units = Number((negative ? -value : value) / UNIT_CENTS) / 100;
  const text = units >= 1_000_000 ? `${oneDecimal.format(units / 1_000_000)} M`
    : units >= 1_000 ? `${oneDecimal.format(units / 1_000)} mil`
      : twoDecimals.format(units);
  return `${negative ? "−" : ""}${text}`;
}
