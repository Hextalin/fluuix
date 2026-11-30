/** General rate of the tax on bank debits and credits: 0,6 % + 0,6 % (ARCA, Decreto 380/2001). */
export const BANK_RATE_BPS = 120;

export type NetCostInput = {
  /** Pesos the group moves between its companies in a month. */
  volume: number;
  /** How many times each peso moves between companies before it leaves the group. */
  hops: number;
  /** Cost of entering and leaving ARGt once (ramp), in basis points. An assumption to confirm. */
  rampBps: number;
};

export type NetCostResult = { bank: number; rail: number; difference: number };

/**
 * Reference comparison for the landing calculator. Through banks, every hop between companies pays
 * the 1,2 %. With the rail, bank costs are paid when money enters and leaves (once), plus the ramp.
 * It is a reference, not a tax saving: exemptions, credits and bank fees are left out on purpose.
 */
export function netCost({ volume, hops, rampBps }: NetCostInput): NetCostResult {
  const pesos = Math.max(0, volume);
  const moves = Math.max(1, Math.floor(hops));
  const bank = Math.round(pesos * moves * BANK_RATE_BPS / 10_000);
  const rail = Math.round(pesos * (BANK_RATE_BPS + Math.max(0, rampBps)) / 10_000);
  return { bank, rail, difference: bank - rail };
}
