import { UNIT } from "./treasury-rail.ts";
import { CENTRAL_ID, DEFAULT_DESTINATION, type DestinationPolicy } from "./treasury-policy.ts";

export type ActivityScenario = "surge" | "normal";
export type AutomationMode = "demo" | "normal";
export type CashAccount = { id: number; nombre: string; saldo: string };
export type Activity = { traffic: number; usualTraffic: number; sales: number; usualSales: number };
export type LoanProposal = { sourceId: number; sourceName: string; destinationId: number; destinationName: string; amount: string; rateBps: number };
export type AutomationDecision = {
  scenario: ActivityScenario;
  activity: Activity;
  /** Operativa evaluada. Las corridas anteriores a la política configurable no lo tienen (era Palermo, ID 1). */
  destinationId?: number;
  destinationName?: string;
  destinationBalance: string;
  threshold: string;
  thresholdSource: "fixed" | "ai" | "simulated";
  explanation: string;
  loan: LoanProposal | null;
  mode: AutomationMode;
};
export type AutomationRun = AutomationDecision & {
  id: string;
  status: "scheduled" | "vetoed" | "skipped" | "submitted" | "confirmed" | "reverted";
  executeAt: string | null;
  result: string | null;
  txHash: `0x${string}` | null;
};

/** Operativa vigilada por la política por defecto (la demo de Palermo). */
export const PALERMO_ID = DEFAULT_DESTINATION.accountId;
/** Mínimo fijo de la política por defecto. */
export const FIXED_THRESHOLD = DEFAULT_DESTINATION.minimum;

export const scenarios: Record<ActivityScenario, Activity> = {
  surge: { traffic: 140, usualTraffic: 100, sales: 130, usualSales: 100 },
  normal: { traffic: 100, usualTraffic: 100, sales: 100, usualSales: 100 },
};

export function isSurge(activity: Activity) {
  return activity.traffic > activity.usualTraffic || activity.sales > activity.usualSales;
}

/** Rango del umbral preventivo en centésimos de token: del mínimo fijo a la mitad del objetivo. */
export function preventiveBounds(destination: DestinationPolicy) {
  const floor = destination.minimum * BigInt(100) / UNIT;
  const ceiling = destination.target / BigInt(2) * BigInt(100) / UNIT;
  if (ceiling <= floor || ceiling > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return { floor: Number(floor), ceiling: Number(ceiling) };
}

/** El umbral preventivo solo aplica con señales de suba y un saldo entre el mínimo y la mitad del objetivo. */
export function canPredict(destination: DestinationPolicy, balance: bigint, activity: Activity) {
  return isSurge(activity) && balance >= destination.minimum && balance < destination.target / BigInt(2) &&
    preventiveBounds(destination) !== null;
}

export function thresholdFromHundredths(hundredths: number) {
  return BigInt(hundredths) * UNIT / BigInt(100);
}

export function loanCandidate(
  accounts: CashAccount[],
  reserves: ReadonlyMap<number, bigint>,
  threshold: bigint,
  policy: DestinationPolicy = DEFAULT_DESTINATION,
) {
  const destination = accounts.find(account => account.id === policy.accountId);
  if (!destination || BigInt(destination.saldo) >= threshold) return null;
  const missing = policy.target - BigInt(destination.saldo);
  if (missing <= BigInt(0)) return null;
  const amount = missing < policy.maxLoan ? missing : policy.maxLoan;
  const eligible = accounts.flatMap(account => {
    const reserve = reserves.get(account.id);
    if (account.id === policy.accountId || reserve === undefined) return [];
    const available = BigInt(account.saldo) - reserve;
    return available >= amount ? [{ account, available }] : [];
  });
  const funding = eligible.find(({ account }) => account.id === CENTRAL_ID) ?? eligible.reduce<(typeof eligible)[number] | undefined>(
    (best, candidate) => !best || candidate.available > best.available ? candidate : best, undefined,
  );
  if (!funding) return null;
  return {
    sourceId: funding.account.id, sourceName: funding.account.nombre,
    destinationId: destination.id, destinationName: destination.nombre,
    amount: amount.toString(), rateBps: policy.rateBps,
  } satisfies LoanProposal;
}

export function proposalStillValid(
  accounts: CashAccount[],
  reserves: ReadonlyMap<number, bigint>,
  threshold: bigint,
  loan: LoanProposal,
  target: bigint = DEFAULT_DESTINATION.target,
) {
  const destination = accounts.find(account => account.id === loan.destinationId);
  const source = accounts.find(account => account.id === loan.sourceId);
  const reserve = reserves.get(loan.sourceId);
  const amount = BigInt(loan.amount);
  return Boolean(destination && source && reserve !== undefined && BigInt(destination.saldo) < threshold &&
    BigInt(destination.saldo) + amount <= target && BigInt(source.saldo) - amount >= reserve);
}

export type DestinationAssessment = {
  policy: DestinationPolicy;
  account: CashAccount;
  threshold: bigint;
  loan: LoanProposal | null;
};

/**
 * La operativa más urgente es la de menor saldo respecto de su umbral. Por defecto, solo entre las que tienen un
 * préstamo posible; con `requireLoan: false`, entre todas (sirve para explicar por qué no se movió caja).
 */
export function mostUrgent<T extends DestinationAssessment>(assessments: T[], { requireLoan = true } = {}) {
  return assessments.filter(item => !requireLoan || item.loan).reduce<T | undefined>((best, item) => {
    if (!best) return item;
    const left = BigInt(item.account.saldo) * best.threshold;
    const right = BigInt(best.account.saldo) * item.threshold;
    return left < right || (left === right && item.account.id < best.account.id) ? item : best;
  }, undefined);
}
