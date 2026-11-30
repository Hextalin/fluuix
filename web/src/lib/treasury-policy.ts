import { UNIT, parseArgt } from "./treasury-rail.ts";

/** Reglas de una operativa que el agente vigila: cuándo le falta caja y cómo se la presta el grupo. */
export type DestinationPolicy = {
  accountId: number;
  /** Mínimo fijo: por debajo de este saldo se propone un préstamo. */
  minimum: bigint;
  /** Saldo al que se repone la operativa. */
  target: bigint;
  /** Tope de cada préstamo automático. */
  maxLoan: bigint;
  /** Tasa por defecto del préstamo, en puntos básicos de TNA. */
  rateBps: number;
  /** Ventana de veto en modo normal. El escenario de pitch usa siempre 5 segundos. */
  vetoSeconds: number;
};

export type TreasuryPolicy = {
  destinations: DestinationPolicy[];
  /** Operativas que pueden prestar y la reserva que tienen que conservar. */
  reserves: Map<number, bigint>;
  source: "default" | "database";
};

export type PolicyRow = {
  account_id: number;
  monitored: boolean;
  minimum: string | null;
  target: string | null;
  max_loan: string | null;
  rate_bps: number | null;
  veto_seconds: number | null;
  funding_reserve: string | null;
};

export const CENTRAL_ID = 0;
export const PITCH_VETO_SECONDS = 5;
export const VETO_LIMITS = { min: 30, max: 3600 } as const;

/** Política de la demo en Fuji: Palermo (ID 1) se repone desde Caja central, que conserva 5 mARGt. */
export const DEFAULT_DESTINATION: DestinationPolicy = {
  accountId: 1,
  minimum: UNIT / BigInt(4),
  target: BigInt(2) * UNIT,
  maxLoan: BigInt(2) * UNIT,
  rateBps: 500,
  vetoSeconds: 180,
};
const DEFAULT_CENTRAL_RESERVE = BigInt(5) * UNIT;

/** Reservas extra heredadas de `TREASURY_AUTOMATION_RESERVES`, p. ej. {"2":"5"}. Solo aplican a la política por defecto. */
export function parseLegacyReserves(raw: string | undefined): Map<number, bigint> {
  const reserves = new Map<number, bigint>();
  if (!raw) return reserves;
  const extra: unknown = JSON.parse(raw);
  if (!extra || typeof extra !== "object" || Array.isArray(extra)) throw new Error("Reservas inválidas");
  for (const [id, amount] of Object.entries(extra)) {
    if (!/^\d+$/.test(id) || !Number.isSafeInteger(Number(id)) || Number(id) < 2 ||
        typeof amount !== "string" || !/^\d+(\.\d{1,18})?$/.test(amount)) {
      throw new Error("Reservas inválidas");
    }
    const [whole, fraction = ""] = amount.split(".");
    reserves.set(Number(id), BigInt(whole) * UNIT + BigInt(fraction.padEnd(18, "0")));
  }
  return reserves;
}

export function defaultPolicy(extraReserves: ReadonlyMap<number, bigint> = new Map()): TreasuryPolicy {
  return {
    destinations: [DEFAULT_DESTINATION],
    reserves: new Map([[CENTRAL_ID, DEFAULT_CENTRAL_RESERVE], ...extraReserves]),
    source: "default",
  };
}

/** Las filas de `treasury_policies` reemplazan por completo a la política por defecto. */
export function policyFromRows(rows: PolicyRow[], extraReserves?: ReadonlyMap<number, bigint>): TreasuryPolicy {
  if (!rows.length) return defaultPolicy(extraReserves);
  const destinations: DestinationPolicy[] = [];
  const reserves = new Map<number, bigint>();
  for (const row of [...rows].sort((a, b) => a.account_id - b.account_id)) {
    if (row.monitored && row.minimum !== null && row.target !== null && row.max_loan !== null &&
        row.rate_bps !== null && row.veto_seconds !== null) {
      destinations.push({
        accountId: row.account_id, minimum: BigInt(row.minimum), target: BigInt(row.target),
        maxLoan: BigInt(row.max_loan), rateBps: row.rate_bps, vetoSeconds: row.veto_seconds,
      });
    }
    if (row.funding_reserve !== null) reserves.set(row.account_id, BigInt(row.funding_reserve));
  }
  return { destinations, reserves, source: "database" };
}

/** Filas equivalentes a una política, para guardar la política por defecto antes del primer cambio. */
export function policyToRows(policy: TreasuryPolicy): PolicyRow[] {
  const ids = new Set([...policy.destinations.map(d => d.accountId), ...policy.reserves.keys()]);
  return [...ids].sort((a, b) => a - b).map(id => {
    const destination = policy.destinations.find(d => d.accountId === id);
    const reserve = policy.reserves.get(id);
    return {
      account_id: id,
      monitored: Boolean(destination),
      minimum: destination?.minimum.toString() ?? null,
      target: destination?.target.toString() ?? null,
      max_loan: destination?.maxLoan.toString() ?? null,
      rate_bps: destination?.rateBps ?? null,
      veto_seconds: destination?.vetoSeconds ?? null,
      funding_reserve: reserve === undefined ? null : reserve.toString(),
    };
  });
}

export type PolicyInput = {
  accountId: number;
  monitored: boolean;
  minimum?: string;
  target?: string;
  maxLoan?: string;
  ratePercent?: string;
  vetoSeconds?: number;
  fundingReserve?: string | null;
};

/** Valida lo que manda la API. Los montos van en formato argentino ("1.250,50"), igual que en el resto de la API. */
export function rowFromInput(input: unknown): PolicyRow {
  if (!input || typeof input !== "object") throw new Error("Enviá la política de una operativa.");
  const value = input as Record<string, unknown>;
  const { accountId, monitored } = value;
  if (typeof accountId !== "number" || !Number.isSafeInteger(accountId) || accountId < 0 || accountId > 2147483647) {
    throw new Error("Elegí una operativa válida.");
  }
  if (typeof monitored !== "boolean") throw new Error("Indicá si el agente vigila esta operativa.");
  const amount = (field: string, label: string, allowZero = false) => {
    const raw = value[field];
    if (typeof raw !== "string") throw new Error(`Ingresá ${label}.`);
    try {
      return BigInt(parseArgt(raw, allowZero));
    } catch (error) {
      throw new Error(`${label[0].toUpperCase()}${label.slice(1)}: ${(error as Error).message}`);
    }
  };

  let fundingReserve: bigint | null = null;
  if (value.fundingReserve !== undefined && value.fundingReserve !== null) {
    fundingReserve = amount("fundingReserve", "la reserva para prestar", true);
  }
  if (!monitored) {
    if (fundingReserve === null) throw new Error("Una operativa sin vigilancia tiene que tener una reserva para prestar.");
    return { account_id: accountId, monitored, minimum: null, target: null, max_loan: null, rate_bps: null, veto_seconds: null, funding_reserve: fundingReserve.toString() };
  }
  if (accountId === CENTRAL_ID) throw new Error("La caja central no se repone: es la fuente de los préstamos.");
  const minimum = amount("minimum", "el mínimo", true);
  const target = amount("target", "el objetivo");
  const maxLoan = amount("maxLoan", "el préstamo máximo");
  if (target <= minimum) throw new Error("El objetivo tiene que ser mayor al mínimo.");
  const rawRate = value.ratePercent;
  if (typeof rawRate !== "string" || !/^\d{1,3}(?:[,.]\d{1,2})?$/.test(rawRate.trim())) {
    throw new Error("Ingresá una tasa entre 0 y 100%, con hasta dos decimales.");
  }
  const [whole, fraction = ""] = rawRate.trim().split(/[,.]/);
  const rateBps = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (rateBps > 10000) throw new Error("Ingresá una tasa entre 0 y 100%.");
  const vetoSeconds = value.vetoSeconds;
  if (typeof vetoSeconds !== "number" || !Number.isInteger(vetoSeconds) || vetoSeconds < VETO_LIMITS.min || vetoSeconds > VETO_LIMITS.max) {
    throw new Error(`La ventana de veto va de ${VETO_LIMITS.min} a ${VETO_LIMITS.max} segundos.`);
  }
  return {
    account_id: accountId, monitored, minimum: minimum.toString(), target: target.toString(),
    max_loan: maxLoan.toString(), rate_bps: rateBps, veto_seconds: vetoSeconds,
    funding_reserve: fundingReserve === null ? null : fundingReserve.toString(),
  };
}

/** Versión serializable de la política para la API. */
export function policyToJson(policy: TreasuryPolicy) {
  return {
    source: policy.source,
    destinations: policy.destinations.map(d => ({
      accountId: d.accountId, minimum: d.minimum.toString(), target: d.target.toString(),
      maxLoan: d.maxLoan.toString(), rateBps: d.rateBps, vetoSeconds: d.vetoSeconds,
    })),
    reserves: [...policy.reserves].map(([accountId, reserve]) => ({ accountId, reserve: reserve.toString() })),
  };
}
