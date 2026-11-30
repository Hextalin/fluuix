import { createHash, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { createWalletClient, erc20Abi, http, keccak256, parseAbi, stringToHex, type Address, type Hash } from "viem";
import { avalancheFuji } from "viem/chains";
import { treasuryConfig } from "../config";
import { parseScenario, planScenario, SCENARIO_CONCEPT, type ScenarioStep } from "../presenter";
import { formatArgt } from "../treasury-rail";
import { vaultAbi } from "../vault-abi";
import { fuji, readOperativas, vaultSettings } from "./fuji";
import { ApiError } from "./http";
import { database } from "./intercompany-db";
import { automationEnabled, listRuns, signer } from "./treasury-automation-service";

/**
 * Presenter mode (UI-06). It only exists with `PRESENTER_SECRET` set and only on the dedicated demo
 * vault (`TREASURY_AUTOMATION_VAULT`): it moves funds with the automation wallet to stage the demo.
 * Never enable it on a deploy with clients.
 */
const scenarioAbi = parseAbi([
  "function depositar(uint256 id, uint256 monto)",
  "function retirar(uint256 id, address para, uint256 monto)",
  "function transferirInterno(uint256 desde, uint256 hacia, uint256 monto, string concepto)",
]);
const faucetAbi = parseAbi(["function faucet()"]);
const treasurerRole = keccak256(stringToHex("TESORERO"));
const MIN_GAS = BigInt("1000000000000000"); // 0,001 AVAX: Fuji charges 160 wei per gas unit, so this is plenty.

const digest = (value: string) => createHash("sha256").update(value).digest();

export function requirePresenter(request: NextRequest) {
  const secret = process.env.PRESENTER_SECRET?.trim();
  // 404, not 401: without the secret the mode does not exist.
  if (!secret || secret.length < 16 || treasuryConfig.mode !== "chain") throw new ApiError(404, "El modo presentación no está activado.");
  const supplied = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1] ?? "";
  if (!timingSafeEqual(digest(supplied), digest(secret))) throw new ApiError(401, "La clave del presentador no es correcta.");
  const settings = vaultSettings();
  if (!automationEnabled(settings.vault)) throw new ApiError(404, "El modo presentación solo funciona en el vault de demo.");
  return settings;
}

function scenarioTargets() {
  try {
    return parseScenario(process.env.PRESENTER_SCENARIO);
  } catch (error) {
    throw new ApiError(503, `Revisá PRESENTER_SCENARIO: ${error instanceof Error ? error.message : "formato inválido"}.`);
  }
}

export type PresenterCheck = { id: string; label: string; ok: boolean; detail: string };
type Settings = ReturnType<typeof vaultSettings>;

const serializeStep = (step: ScenarioStep) => ({ ...step, amount: step.amount.toString() });

async function check(id: string, label: string, run: () => Promise<{ ok: boolean; detail: string }>): Promise<PresenterCheck> {
  try {
    return { id, label, ...await run() };
  } catch (error) {
    const missing = typeof error === "object" && error !== null && "code" in error && error.code === "42P01";
    const message = error instanceof Error ? error.message.split("\n")[0].slice(0, 160) : "No respondió.";
    return { id, label, ok: false, detail: missing ? "Falta aplicar una migración de la base." : /DATABASE_URL/.test(message) ? "Falta configurar DATABASE_URL." : message };
  }
}

/** Everything that has to be green before starting the live demo. */
export async function presenterStatus(settings: Settings) {
  const account = signer();
  const targets = scenarioTargets();
  const accounts = await readOperativas(settings);
  const plan = planScenario(accounts, targets);
  const deposits = plan.reduce((sum, step) => step.kind === "deposit" ? sum + step.amount : sum, BigInt(0));

  const checks = await Promise.all([
    check("rpc", "RPC de Avalanche Fuji", async () => {
      const started = Date.now();
      const block = await fuji.getBlockNumber();
      return { ok: true, detail: `Bloque ${block} · respondió en ${Date.now() - started} ms` };
    }),
    check("gas", "AVAX para gas en la wallet de demo", async () => {
      const balance = await fuji.getBalance({ address: account.address });
      return { ok: balance >= MIN_GAS, detail: `${formatArgt(balance.toString(), 6)} AVAX en ${account.address.slice(0, 6)}…${account.address.slice(-4)}` };
    }),
    check("role", "Rol TESORERO de la wallet de demo", async () => {
      const allowed = await fuji.readContract({ address: settings.vault, abi: vaultAbi, functionName: "hasRole", args: [treasurerRole, account.address] });
      return { ok: allowed, detail: allowed ? "Puede mover fondos entre operativas." : "Sin el rol no puede preparar el escenario ni ejecutar al agente." };
    }),
    check("token", `${treasuryConfig.tokenSymbol} para depositar`, async () => {
      const balance = await fuji.readContract({ address: settings.token, abi: erc20Abi, functionName: "balanceOf", args: [account.address] });
      const enough = balance >= deposits;
      return { ok: true, detail: `${formatArgt(balance.toString())} en la wallet${deposits > BigInt(0) ? ` · el escenario necesita ${formatArgt(deposits.toString())}${enough ? "" : "; se piden al faucet"}` : ""}` };
    }),
    check("database", "Base de datos", async () => {
      await database().query("SELECT 1");
      return { ok: true, detail: "Responde." };
    }),
    check("indexer", "Indexador de eventos", async () => {
      const { rows } = await database().query<{ last_block: string; updated_at: Date }>("SELECT last_block, updated_at FROM vault_index_state WHERE vault_address = $1", [settings.vault]);
      if (!rows[0]) return { ok: false, detail: "Todavía no indexó este vault. Abrí la vista del grupo o corré el cron una vez." };
      const minutes = Math.round((Date.now() - rows[0].updated_at.getTime()) / 60_000);
      return { ok: true, detail: `Hasta el bloque ${rows[0].last_block} · actualizado hace ${minutes} min` };
    }),
    check("cron", "Cron de tesorería", async () => ({
      ok: (process.env.CRON_SECRET?.trim().length ?? 0) >= 16,
      detail: (process.env.CRON_SECRET?.trim().length ?? 0) >= 16 ? "Configurado. Vercel lo llama una vez por día." : "Falta CRON_SECRET: las propuestas solo se ejecutan con la app abierta.",
    })),
    check("automation", "Agente sin corridas pendientes", async () => {
      const active = (await listRuns(settings.vault)).find(run => run.status === "scheduled" || run.status === "submitted");
      return { ok: !active, detail: active ? "Hay una propuesta en curso: vetala o esperá que termine." : "Listo para evaluar." };
    }),
    check("scenario", "Saldos del guion", async () => ({
      ok: plan.length === 0,
      detail: plan.length === 0 ? "El vault ya está en posición." : `${plan.length === 1 ? "Falta 1 movimiento" : `Faltan ${plan.length} movimientos`}: usá Preparar escenario.`,
    })),
  ]);

  return {
    wallet: account.address,
    accounts,
    targets: Object.fromEntries([...targets].map(([id, amount]) => [id, amount.toString()])),
    plan: plan.map(serializeStep),
    checks,
  };
}

let running = false;

/** Leaves the scenario accounts at their target balances. Idempotent: it plans again from the chain. */
export async function prepareScenario(settings: Settings) {
  if (running) throw new ApiError(409, "Ya se está preparando el escenario.");
  running = true;
  try {
    const account = signer();
    const wallet = createWalletClient({ account, chain: avalancheFuji, transport: http(process.env.AVALANCHE_RPC_URL?.trim() || treasuryConfig.rpcUrl) });
    const plan = planScenario(await readOperativas(settings), scenarioTargets());
    const done: { step: ReturnType<typeof serializeStep> | { kind: "faucet" | "approve" }; hash: Hash }[] = [];

    async function send(request: Parameters<typeof wallet.writeContract>[0]) {
      const hash = await wallet.writeContract(request).catch((error: unknown) => {
        const text = error instanceof Error ? `${error.message} ${"shortMessage" in error ? String(error.shortMessage) : ""}` : "";
        if (/insufficient funds/i.test(text)) throw new ApiError(409, "La wallet de demo no tiene AVAX para pagar el gas. Cargale AVAX de prueba desde el faucet de Fuji.");
        if (/AccessControlUnauthorizedAccount/.test(text)) throw new ApiError(409, "La wallet de demo no tiene el rol TESORERO en el vault.");
        throw new ApiError(502, `Fuji rechazó la transacción: ${text.split("\n")[0].slice(0, 160)}`);
      });
      const receipt = await fuji.waitForTransactionReceipt({ hash, timeout: 60_000 });
      if (receipt.status !== "success") throw new ApiError(502, `La transacción ${hash} se revirtió en Fuji.`);
      return hash;
    }

    const deposits = plan.reduce((sum, step) => step.kind === "deposit" ? sum + step.amount : sum, BigInt(0));
    if (deposits > BigInt(0)) {
      const balance = await fuji.readContract({ address: settings.token, abi: erc20Abi, functionName: "balanceOf", args: [account.address] });
      if (balance < deposits) {
        try {
          done.push({ step: { kind: "faucet" }, hash: await send({ address: settings.token, abi: faucetAbi, functionName: "faucet", account, chain: avalancheFuji }) });
        } catch {
          throw new ApiError(409, "La wallet de demo no tiene tokens suficientes y el faucet todavía no está disponible (una vez por hora).");
        }
      }
      const allowance = await fuji.readContract({ address: settings.token, abi: erc20Abi, functionName: "allowance", args: [account.address, settings.vault] });
      if (allowance < deposits) {
        done.push({ step: { kind: "approve" }, hash: await send({ address: settings.token, abi: erc20Abi, functionName: "approve", args: [settings.vault, deposits], account, chain: avalancheFuji }) });
      }
    }

    for (const step of plan) {
      const hash = step.kind === "transfer"
        ? await send({ address: settings.vault, abi: scenarioAbi, functionName: "transferirInterno", args: [BigInt(step.from), BigInt(step.to), step.amount, SCENARIO_CONCEPT], account, chain: avalancheFuji })
        : step.kind === "deposit"
          ? await send({ address: settings.vault, abi: scenarioAbi, functionName: "depositar", args: [BigInt(step.to), step.amount], account, chain: avalancheFuji })
          : await send({ address: settings.vault, abi: scenarioAbi, functionName: "retirar", args: [BigInt(step.from), account.address as Address, step.amount], account, chain: avalancheFuji });
      done.push({ step: serializeStep(step), hash });
    }

    return { transactions: done, accounts: await readOperativas(settings) };
  } finally {
    running = false;
  }
}
