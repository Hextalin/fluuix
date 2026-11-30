import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { encodeFunctionData, keccak256, type Address, type Hex, type TransactionSerialized } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { avalancheFuji } from "viem/chains";
import {
  canPredict, loanCandidate, mostUrgent, preventiveBounds, proposalStillValid, scenarios, thresholdFromHundredths,
  type ActivityScenario, type AutomationDecision, type AutomationMode, type AutomationRun, type DestinationAssessment,
} from "../treasury-automation";
import { PITCH_VETO_SECONDS, parseLegacyReserves, policyFromRows, policyToRows, type PolicyRow, type TreasuryPolicy } from "../treasury-policy";
import { formatArgt } from "../treasury-rail";
import { vaultAbi } from "../vault-abi";
import { fuji, readOperativas, requireTreasurer, vaultSettings } from "./fuji";
import { ApiError } from "./http";
import { database } from "./intercompany-db";
import { confirmOperation, transferArgs } from "./intercompany-service";
import { predictThreshold } from "./treasury-model";
import type { authorize } from "./wallet-session";

type Access = Awaited<ReturnType<typeof authorize>>;
type RunRow = { id: string; decision: AutomationDecision; status: AutomationRun["status"]; execute_at: Date | null; result: string | null; tx_hash: Hex | null; signed_transaction: TransactionSerialized | null };

/** Tiempo que la ejecución en segundo plano puede usar dentro del `maxDuration` de 300 s de la ruta. */
export const BACKGROUND_BUDGET_MS = 270_000;
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export function automationEnabled(vault: string) {
  return Boolean(vault) && process.env.TREASURY_AUTOMATION_VAULT?.trim().toLowerCase() === vault.toLowerCase();
}

export function signer() {
  const key = process.env.TREASURY_AUTOMATION_PRIVATE_KEY?.trim();
  if (!key || !/^0x[\da-fA-F]{64}$/.test(key)) throw new ApiError(503, "Configurá la clave de la wallet automática de Fuji.");
  return privateKeyToAccount(key as Hex);
}

function legacyReserves() {
  try {
    return parseLegacyReserves(process.env.TREASURY_AUTOMATION_RESERVES);
  } catch {
    throw new ApiError(503, "Revisá las reservas de las operativas habilitadas para prestar.");
  }
}

/** Política del vault guardada en `treasury_policies`. Sin filas (o sin la migración 004), usa la de la demo. */
export async function loadPolicy(vault: Address): Promise<TreasuryPolicy> {
  try {
    const { rows } = await database().query<PolicyRow>(`SELECT account_id, monitored, minimum::text, target::text, max_loan::text,
      rate_bps, veto_seconds, funding_reserve::text FROM treasury_policies WHERE vault_address = $1`, [vault]);
    return policyFromRows(rows, legacyReserves());
  } catch (error) {
    if (typeof error === "object" && error && "code" in error && error.code === "42P01") return policyFromRows([], legacyReserves());
    throw error;
  }
}

const policyColumns = "account_id, monitored, minimum, target, max_loan, rate_bps, veto_seconds, funding_reserve";

/**
 * Guarda la política de una operativa. Si el vault todavía usa la política por defecto, primero la guarda completa,
 * para que el cambio no borre la vigilancia de Palermo ni la reserva de la central.
 */
export async function savePolicy(vault: Address, row: PolicyRow) {
  const client = await database().connect();
  try {
    await client.query("BEGIN");
    await client.query(`INSERT INTO treasury_policies (vault_address, ${policyColumns})
      SELECT $1, ${policyColumns} FROM jsonb_to_recordset($2::jsonb) AS d(account_id integer, monitored boolean, minimum numeric,
        target numeric, max_loan numeric, rate_bps smallint, veto_seconds integer, funding_reserve numeric)
      WHERE NOT EXISTS (SELECT 1 FROM treasury_policies WHERE vault_address = $1)
      ON CONFLICT DO NOTHING`, [vault, JSON.stringify(policyToRows(policyFromRows([], legacyReserves())))]);
    await client.query(`INSERT INTO treasury_policies (vault_address, ${policyColumns})
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      ON CONFLICT (vault_address, account_id) DO UPDATE SET monitored = EXCLUDED.monitored, minimum = EXCLUDED.minimum,
        target = EXCLUDED.target, max_loan = EXCLUDED.max_loan, rate_bps = EXCLUDED.rate_bps,
        veto_seconds = EXCLUDED.veto_seconds, funding_reserve = EXCLUDED.funding_reserve, updated_at = now()`,
    [vault, row.account_id, row.monitored, row.minimum, row.target, row.max_loan, row.rate_bps, row.veto_seconds, row.funding_reserve]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    if (typeof error === "object" && error && "code" in error && error.code === "42P01") {
      throw new ApiError(503, "Aplicá la migración 004_treasury_policies.sql para guardar la política.");
    }
    throw error;
  } finally {
    client.release();
  }
  return loadPolicy(vault);
}

/** Acceso del servidor para el cron: el mismo vault configurado y la wallet automática como firmante. */
export function automationAccess(): Access {
  const settings = vaultSettings();
  if (!automationEnabled(settings.vault)) throw new ApiError(404, "La automatización está desactivada para este vault.");
  return { ...settings, wallet: signer().address.toLowerCase() as Address };
}

function toRun(row: RunRow): AutomationRun {
  return { ...row.decision, id: row.id, status: row.status, executeAt: row.execute_at?.toISOString() ?? null, result: row.result, txHash: row.tx_hash };
}

async function findRun(vault: Address, id: string) {
  const { rows } = await database().query<RunRow>("SELECT * FROM treasury_automation_runs WHERE vault_address = $1 AND id = $2", [vault, id]);
  if (!rows[0]) throw new ApiError(404, "No se encontró esta evaluación de tesorería.");
  return rows[0];
}

export async function listRuns(vault: Address) {
  const { rows } = await database().query<RunRow>(`SELECT id, decision, status, execute_at, result, tx_hash FROM treasury_automation_runs
    WHERE vault_address = $1 ORDER BY (status IN ('scheduled', 'submitted')) DESC, created_at DESC LIMIT 8`, [vault]);
  return rows.map(toRun);
}

export async function evaluateTreasury(access: Access, mode: AutomationMode, scenario: ActivityScenario) {
  const active = (await listRuns(access.vault)).find(run => run.status === "scheduled" || run.status === "submitted");
  if (active) return active;

  const [accounts, policy] = await Promise.all([readOperativas(access), loadPolicy(access.vault)]);
  const activity = scenarios[scenario];
  type Assessment = DestinationAssessment & { prediction: Awaited<ReturnType<typeof predictThreshold>>; predictable: boolean };
  const assessments: Assessment[] = [];
  for (const destinationPolicy of policy.destinations) {
    const account = accounts.find(item => item.id === destinationPolicy.accountId);
    if (!account) continue;
    const bounds = preventiveBounds(destinationPolicy);
    const predictable = canPredict(destinationPolicy, BigInt(account.saldo), activity);
    const prediction = predictable && bounds ? await predictThreshold(activity, account.saldo, mode, bounds) : null;
    const threshold = prediction ? thresholdFromHundredths(prediction.thresholdHundredths) : destinationPolicy.minimum;
    const loan = loanCandidate(accounts, policy.reserves, threshold, destinationPolicy);
    assessments.push({ policy: destinationPolicy, account, threshold, loan, prediction, predictable });
  }
  if (!assessments.length) throw new ApiError(422, "Ninguna operativa vigilada por la política de tesorería está activa en el vault.");

  // Con préstamo posible, la más urgente. Si no, la que está más cerca de su umbral, para explicar por qué no se mueve caja.
  const chosen = mostUrgent(assessments) ?? mostUrgent(assessments, { requireLoan: false }) ?? assessments[0];
  const { account: destination, policy: destinationPolicy, threshold, loan, prediction, predictable } = chosen;
  const balance = BigInt(destination.saldo);
  const thresholdSource = prediction ? (mode === "demo" ? "simulated" : "ai") : "fixed";
  const shownBalance = formatArgt(destination.saldo, 18);
  const shownThreshold = formatArgt(threshold.toString(), 18);
  const evidence = prediction?.basis === "both" ? "el tráfico y las ventas" : prediction?.basis === "sales" ? "las ventas" : "el tráfico";
  const explanation = prediction
    ? `Por la suba en ${evidence}, ${mode === "demo" ? "el escenario simula" : "el agente propone"} un umbral preventivo de ${shownThreshold} mARGt. ${destination.nombre} tiene ${shownBalance} mARGt.`
    : `${destination.nombre} tiene ${shownBalance} mARGt frente al mínimo fijo de ${formatArgt(destinationPolicy.minimum.toString(), 18)} mARGt.${mode === "normal" && predictable ? " La evaluación preventiva de IA no estuvo disponible." : ""}`;
  const scope = assessments.length > 1 ? ` Se evaluaron ${assessments.length} operativas.` : "";
  const decision: AutomationDecision = {
    scenario, activity, destinationId: destination.id, destinationName: destination.nombre,
    destinationBalance: destination.saldo, threshold: threshold.toString(), thresholdSource, mode, loan,
    explanation: (loan ? `${explanation} ${loan.sourceName} puede prestar ${formatArgt(loan.amount, 18)} mARGt y conservar su reserva.` : explanation) + scope,
  };
  if (loan) {
    const account = signer();
    const [gasBalance] = await Promise.all([fuji.getBalance({ address: account.address }), requireTreasurer(access.vault, account.address)]);
    if (gasBalance === BigInt(0)) throw new ApiError(503, "La wallet automática necesita AVAX de prueba para el gas.");
  }
  const result = loan ? null : balance >= threshold ? "El saldo alcanza el umbral aplicable." : "Las operativas habilitadas necesitan conservar sus reservas.";
  const vetoSeconds = mode === "demo" ? PITCH_VETO_SECONDS : destinationPolicy.vetoSeconds;
  const { rows } = await database().query<RunRow>(`INSERT INTO treasury_automation_runs (id, vault_address, status, decision, execute_at, result)
    VALUES ($1, $2, $3, $4, CASE WHEN $5::integer IS NOT NULL THEN now() + $5 * interval '1 second' END, $6)
    ON CONFLICT DO NOTHING RETURNING *`,
  [randomUUID(), access.vault, loan ? "scheduled" : "skipped", decision, loan ? vetoSeconds : null, result]);
  if (rows[0]) return toRun(rows[0]);
  const [latest] = await listRuns(access.vault);
  if (!latest) throw new ApiError(409, "La evaluación cambió. Volvé a consultar el estado.");
  return latest;
}

export async function vetoRun(vault: Address, id: string) {
  const { rows } = await database().query<RunRow>(`UPDATE treasury_automation_runs SET status = 'vetoed', result = 'El tesorero vetó la propuesta.'
    WHERE vault_address = $1 AND id = $2 AND status = 'scheduled' AND execute_at > now() RETURNING *`, [vault, id]);
  if (rows[0]) return toRun(rows[0]);
  const run = await findRun(vault, id);
  if (run.status === "vetoed") return toRun(run);
  throw new ApiError(409, "El plazo para vetar esta propuesta ya terminó.");
}

async function prepareSignedRun(access: Access, run: RunRow) {
  const { vault } = access;
  const { id, decision: { loan, threshold } } = run;
  if (!loan) throw new Error("Scheduled run has no loan");
  const [accounts, policy] = await Promise.all([readOperativas(access), loadPolicy(vault)]);
  const destinationPolicy = policy.destinations.find(item => item.accountId === loan.destinationId);
  if (!destinationPolicy || !proposalStillValid(accounts, policy.reserves, BigInt(threshold), loan, destinationPolicy.target)) {
    await database().query(`UPDATE treasury_automation_runs SET status = 'skipped', result = 'Los saldos cambiaron y la propuesta dejó de cumplir la política.'
      WHERE vault_address = $1 AND id = $2 AND status = 'scheduled' AND execute_at <= now()`, [vault, id]);
    return findRun(vault, id);
  }

  const account = signer();
  const args = transferArgs({ ...loan, id });
  await fuji.simulateContract({ account: account.address, address: vault, abi: vaultAbi, functionName: "transferirInterno", args });
  const request = await fuji.prepareTransactionRequest({ account, chain: avalancheFuji, type: "eip1559", to: vault,
    data: encodeFunctionData({ abi: vaultAbi, functionName: "transferirInterno", args }) });
  const serialized = await account.signTransaction(request);
  const hash = keccak256(serialized);

  // Only the transaction that wins this update can be broadcast. The ledger row commits with it.
  await database().query(`WITH won AS (
    UPDATE treasury_automation_runs SET status = 'submitted', tx_hash = $3, signed_transaction = $4
    WHERE vault_address = $1 AND id = $2 AND status = 'scheduled' AND execute_at <= now()
    RETURNING id, vault_address, tx_hash
  ) INSERT INTO intercompany_operations
    (id, vault_address, signer, source_id, destination_id, source_name, destination_name, amount, kind, rate_bps, note, status, tx_hash)
    SELECT id, vault_address, $5, $6, $7, $8, $9, $10, 'loan', $11, 'Préstamo automático del agente de tesorería', 'submitted', tx_hash FROM won`,
  [vault, id, hash, serialized, account.address.toLowerCase(), loan.sourceId, loan.destinationId, loan.sourceName, loan.destinationName, loan.amount, loan.rateBps]);
  return findRun(vault, id);
}

export async function advanceRun(access: Access, id: string) {
  const { vault } = access;
  let run = await findRun(vault, id);
  if (run.status === "scheduled") {
    const due = await database().query("SELECT 1 FROM treasury_automation_runs WHERE id = $1 AND status = 'scheduled' AND execute_at <= now()", [id]);
    if (!due.rowCount) return toRun(await findRun(vault, id));
    run = await prepareSignedRun(access, run);
  }
  if (run.status !== "submitted" || !run.tx_hash || !run.signed_transaction) return toRun(run);

  const settlement = await confirmOperation(access, id, run.tx_hash);
  if (settlement.pending) {
    const hash = run.tx_hash;
    try {
      await fuji.sendRawTransaction({ serializedTransaction: run.signed_transaction });
    } catch (error) {
      // A second tab or an earlier RPC attempt may already have sent these same bytes.
      if (!await fuji.getTransaction({ hash }).catch(() => null)) throw error;
    }
    return toRun(run);
  }

  const confirmed = settlement.operation?.status === "confirmed";
  const result = confirmed ? "Préstamo registrado y conciliado en Avalanche Fuji." : "Fuji revirtió la transacción.";
  await database().query(`UPDATE treasury_automation_runs SET status = $3, result = $4, signed_transaction = NULL
    WHERE vault_address = $1 AND id = $2 AND status = 'submitted'`, [vault, id, confirmed ? "confirmed" : "reverted", result]);
  return toRun(await findRun(vault, id));
}

const isActive = (run: AutomationRun) => run.status === "scheduled" || run.status === "submitted";

/**
 * Lleva una corrida hasta su final sin depender del navegador: espera el fin del veto, firma, envía y concilia.
 * Es idempotente: si otra pestaña, el cron u otra invocación avanza la misma corrida, solo una transacción se envía.
 */
export async function driveRun(access: Access, id: string, deadline: number) {
  let run = await advanceRun(access, id);
  while (isActive(run)) {
    const wait = run.status === "scheduled" && run.executeAt ? Math.max(250, Date.parse(run.executeAt) - Date.now() + 250) : 2000;
    if (Date.now() + wait > deadline) break;
    await sleep(wait);
    run = await advanceRun(access, id);
  }
  return run;
}

/**
 * Ejecuta la corrida en el servidor después de responder, con `after()`. Solo si el fin del veto entra en el
 * presupuesto de la ruta; las ventanas más largas quedan para el cron.
 */
export function executeInBackground(access: Access, run: AutomationRun, startedAt = Date.now()) {
  if (run.status !== "scheduled" || !run.executeAt) return false;
  const deadline = startedAt + BACKGROUND_BUDGET_MS;
  if (Date.parse(run.executeAt) > deadline - 30_000) return false;
  after(async () => {
    try {
      await driveRun(access, run.id, deadline);
    } catch (error) {
      console.error("Treasury automation background failure", run.id, error instanceof Error ? error.message : "UnknownError");
    }
  });
  return true;
}

/** Para el cron: avanza las corridas enviadas y las que vencen dentro del presupuesto. */
export async function processDueRuns(deadline: number) {
  const access = automationAccess();
  const seconds = Math.max(0, Math.floor((deadline - Date.now()) / 1000) - 30);
  const { rows } = await database().query<{ id: string }>(`SELECT id FROM treasury_automation_runs
    WHERE vault_address = $1 AND (status = 'submitted' OR (status = 'scheduled' AND execute_at <= now() + $2 * interval '1 second'))
    ORDER BY created_at`, [access.vault, seconds]);
  const runs: { id: string; status: AutomationRun["status"] | "error"; error?: string }[] = [];
  for (const { id } of rows) {
    try {
      const run = await driveRun(access, id, deadline);
      runs.push({ id, status: run.status });
    } catch (error) {
      runs.push({ id, status: "error", error: error instanceof ApiError ? error.message : "No se pudo avanzar la corrida." });
    }
  }
  return runs;
}
