import { UNIT, type Operativa, type RailState } from "./treasury-rail.ts";

/**
 * Presenter mode (UI-06): the demo script, the scenario planner and the plan B snapshot. Pure
 * functions, shared by the server (scenario) and the browser (presenter panel and projected tab).
 */

// ---------- Script ----------

export type ScriptStep = { path: string; title: string; note: string };

/** The live demo, in order. The presenter panel and the arrow keys of the projected tab walk it. */
export const presenterScript: ScriptStep[] = [
  { path: "/", title: "El problema y la propuesta", note: "Muchas empresas, una sola caja. Mostrar la franja en vivo de Fuji." },
  { path: "/dashboard", title: "La vista del grupo en Fuji", note: "Caja total, posición intercompany y qué requiere atención hoy." },
  { path: "/sociedades?id=1", title: "Palermo, bajo su mínimo", note: "Días de caja, umbrales y a quién le debe." },
  { path: "/dashboard#automatizacion", title: "El agente propone un préstamo", note: "Disparar la evaluación desde el panel y dejar correr la ventana de veto." },
  { path: "/mover", title: "Un movimiento firmado por el tesorero", note: "Los pasos, los cinco chequeos de conciliación y el tiempo medido." },
  { path: "/dashboard", title: "Todo quedó registrado", note: "La actividad del vault y los indicadores actualizados." },
];

// ---------- Channel between the presenter panel and the projected tab ----------

export const PRESENTER_CHANNEL = "fluuix-presentador";
/** sessionStorage keys of the projected tab. */
export const PRESENTATION_FLAG = "fluuix-presentacion";
export const PRESENTATION_STEP = "fluuix-presentacion-paso";
/** An agent order waiting for the automation panel to mount (it only exists on the group view). */
export const PENDING_AGENT_ORDER = "fluuix-presentacion-agente";

export type AgentOrder =
  | { type: "agent"; action: "evaluate"; scenario: "surge" | "normal"; mode: "demo" | "normal" }
  | { type: "agent"; action: "veto" };

export type PresenterMessage =
  | { type: "ping" }
  | { type: "hello"; path: string; step: number | null }
  | { type: "goto"; path: string; step?: number }
  | { type: "refresh" }
  | AgentOrder
  | { type: "planB"; state: RailState };

// ---------- Scenario ----------

export type ScenarioAccount = { id: number; nombre: string; saldo: string };
export type ScenarioStep =
  | { kind: "transfer"; from: number; to: number; amount: bigint }
  | { kind: "deposit"; to: number; amount: bigint }
  | { kind: "withdraw"; from: number; amount: bigint };

/** Balances of the README demo: Caja central with 9,5 and Palermo with 0,5, below the default threshold. */
export const DEFAULT_SCENARIO = new Map<number, bigint>([[0, BigInt(95) * UNIT / BigInt(10)], [1, UNIT / BigInt(2)]]);

/** `PRESENTER_SCENARIO`, e.g. {"0":"9.5","1":"0.5"}: target balance per account, in tokens. */
export function parseScenario(raw: string | undefined): Map<number, bigint> {
  if (!raw?.trim()) return new Map(DEFAULT_SCENARIO);
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("El escenario tiene que ser un objeto {\"id\": \"saldo\"}.");
  const targets = new Map<number, bigint>();
  for (const [id, value] of Object.entries(parsed)) {
    if (!/^\d+$/.test(id) || typeof value !== "string" || !/^\d+(\.\d{1,18})?$/.test(value)) throw new Error(`Saldo inválido para la operativa ${id}.`);
    const [whole, fraction = ""] = value.split(".");
    targets.set(Number(id), BigInt(whole) * UNIT + BigInt(fraction.padEnd(18, "0")));
  }
  if (!targets.size) throw new Error("El escenario no tiene operativas.");
  return targets;
}

/**
 * Moves that leave each listed account at its target: first between the listed accounts, then a
 * deposit for what is still missing and a withdrawal to the demo wallet for what is left over.
 * Accounts outside the scenario are never touched. Empty when the vault is already in place.
 */
export function planScenario(accounts: ScenarioAccount[], targets: ReadonlyMap<number, bigint>): ScenarioStep[] {
  const surplus: { id: number; amount: bigint }[] = [];
  const deficit: { id: number; amount: bigint }[] = [];
  for (const [id, target] of targets) {
    const account = accounts.find(item => item.id === id);
    if (!account) throw new Error(`La operativa ${id} del escenario no está activa en el vault.`);
    const difference = target - BigInt(account.saldo);
    if (difference > BigInt(0)) deficit.push({ id, amount: difference });
    if (difference < BigInt(0)) surplus.push({ id, amount: -difference });
  }
  const byAmount = (a: { amount: bigint }, b: { amount: bigint }) => a.amount > b.amount ? -1 : a.amount < b.amount ? 1 : 0;
  surplus.sort(byAmount);
  deficit.sort(byAmount);
  const steps: ScenarioStep[] = [];
  for (const need of deficit) {
    for (const source of surplus) {
      if (need.amount === BigInt(0)) break;
      if (source.amount === BigInt(0)) continue;
      const amount = source.amount < need.amount ? source.amount : need.amount;
      steps.push({ kind: "transfer", from: source.id, to: need.id, amount });
      source.amount -= amount;
      need.amount -= amount;
    }
    if (need.amount > BigInt(0)) steps.push({ kind: "deposit", to: need.id, amount: need.amount });
  }
  for (const source of surplus) if (source.amount > BigInt(0)) steps.push({ kind: "withdraw", from: source.id, amount: source.amount });
  return steps;
}

/** Concept of the internal transfers of the scenario, so the activity shows them as demo setup. */
export const SCENARIO_CONCEPT = "DEMO: escenario de presentación";

// ---------- Plan B ----------

/**
 * Simulator state built from the real balances, for when Fuji does not answer mid-demo. The
 * simulator wants dense ids from 0, so gaps (deactivated accounts) become inactive placeholders.
 */
export function railStateFromAccounts(accounts: (ScenarioAccount & { minimo: string; objetivo: string })[]): RailState {
  const maxId = accounts.reduce((max, account) => Math.max(max, account.id), 0);
  const operativas: Operativa[] = Array.from({ length: maxId + 1 }, (_, id) => {
    const account = accounts.find(item => item.id === id);
    if (!account) return { id, nombre: `Operativa ${id}`, saldo: "0", minimo: "0", objetivo: "0", activa: false };
    const minimo = BigInt(account.minimo);
    const objetivo = BigInt(account.objetivo) < minimo ? minimo : BigInt(account.objetivo);
    return { id, nombre: account.nombre, saldo: account.saldo, minimo: minimo.toString(), objetivo: objetivo.toString(), activa: true };
  });
  return { version: 1, walletBalance: "0", totalMovidoInterno: "0", totalPagado: "0", operativas, events: [] };
}
