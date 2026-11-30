import type { Address, Hex } from "viem";
import { blockWindows, decodeVaultLog, normalizeExplorerLog, planSync, type ExplorerLog, type VaultLog } from "../vault-events";
import { fuji, type vaultSettings } from "./fuji";
import { ApiError } from "./http";
import { database } from "./intercompany-db";

type Settings = Pick<ReturnType<typeof vaultSettings>, "vault" | "deployedAt">;
type FetchResult = { logs: VaultLog[]; reached: bigint };

const EXPLORER_PAGE = 1000;
const defaultExplorer = "https://api.routescan.io/v2/network/testnet/evm/43113/etherscan/api";

function explorerUrl() {
  return process.env.VAULT_LOGS_API_URL?.trim() || defaultExplorer;
}

/** El RPC público de Fuji acepta hasta 100 bloques por `eth_getLogs`. */
function rpcRange() {
  const value = Number(process.env.INDEXER_RPC_BLOCK_RANGE);
  return BigInt(Number.isSafeInteger(value) && value > 0 ? value : 100);
}

function missingTable(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && error.code === "42P01";
}

/** API compatible con Etherscan: pagina por eventos, sin límite de rango de bloques. */
async function fetchExplorerLogs(vault: Address, from: bigint, to: bigint, deadline: number): Promise<FetchResult> {
  const logs: VaultLog[] = [];
  let start = from;
  for (;;) {
    if (Date.now() > deadline) return { logs, reached: start - BigInt(1) };
    const url = new URL(explorerUrl());
    for (const [key, value] of Object.entries({
      module: "logs", action: "getLogs", address: vault, fromBlock: start.toString(), toBlock: to.toString(),
      page: "1", offset: String(EXPLORER_PAGE),
    })) url.searchParams.set(key, value);
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`El explorador respondió ${response.status}.`);
    const body = await response.json() as { status?: string; message?: string; result?: unknown };
    if (!Array.isArray(body.result)) throw new Error(`El explorador no devolvió eventos: ${String(body.result ?? body.message)}`);
    const page = (body.result as ExplorerLog[])
      .filter(log => log.address?.toLowerCase() === vault)
      .map(normalizeExplorerLog);
    logs.push(...page);
    if (body.result.length < EXPLORER_PAGE) return { logs, reached: to };
    // La página se cortó: el último bloque puede tener más eventos, así que se vuelve a pedir desde ese bloque.
    const last = page.at(-1)?.blockNumber ?? start;
    if (last <= start) throw new Error("Hay demasiados eventos en un solo bloque para la API del explorador.");
    start = last;
  }
}

/** RPC en ventanas chicas. Se usa para los últimos bloques y si el explorador no responde. */
async function fetchRpcLogs(vault: Address, from: bigint, to: bigint, deadline: number): Promise<FetchResult> {
  const logs: VaultLog[] = [];
  let reached = from - BigInt(1);
  for (const window of blockWindows(from, to, rpcRange())) {
    if (Date.now() > deadline) break;
    try {
      const found = await fuji.getLogs({ address: vault, fromBlock: window.from, toBlock: window.to });
      const times = new Map<bigint, Date>();
      for (const blockNumber of new Set(found.map(log => log.blockNumber).filter((n): n is bigint => n !== null))) {
        const block = await fuji.getBlock({ blockNumber, includeTransactions: false });
        times.set(blockNumber, new Date(Number(block.timestamp) * 1000));
      }
      for (const log of found) {
        if (log.removed || log.blockNumber === null || log.logIndex === null || !log.transactionHash) continue;
        logs.push({
          blockNumber: log.blockNumber, logIndex: log.logIndex,
          transactionHash: log.transactionHash.toLowerCase() as Hex,
          topics: log.topics.map(topic => topic.toLowerCase() as Hex),
          data: log.data.toLowerCase() as Hex,
          blockTime: times.get(log.blockNumber) ?? null,
        });
      }
      reached = window.to;
    } catch (error) {
      if (reached < from) throw error;
      break;
    }
  }
  return { logs, reached };
}

async function readCursor(vault: Address) {
  const { rows } = await database().query<{ last_block: string }>("SELECT last_block FROM vault_index_state WHERE vault_address = $1", [vault]);
  return rows[0] ? BigInt(rows[0].last_block) : null;
}

async function storeEvents(vault: Address, logs: VaultLog[]) {
  const unique = new Map<string, VaultLog>();
  for (const log of logs) {
    const key = `${log.blockNumber}:${log.logIndex}`;
    const previous = unique.get(key);
    if (!previous || (!previous.blockTime && log.blockTime)) unique.set(key, log);
  }
  if (!unique.size) return 0;
  const events = [...unique.values()].map(decodeVaultLog);
  const { rows } = await database().query<{ inserted: boolean }>(`INSERT INTO vault_events
      (vault_address, block_number, log_index, tx_hash, event_name, args, topics, data, block_time)
    SELECT $1, * FROM unnest($2::bigint[], $3::integer[], $4::text[], $5::text[], $6::jsonb[], $7::jsonb[], $8::text[], $9::timestamptz[])
    ON CONFLICT (vault_address, block_number, log_index)
      DO UPDATE SET block_time = COALESCE(vault_events.block_time, EXCLUDED.block_time)
    RETURNING (xmax = 0) AS inserted`, [
    vault,
    events.map(event => event.blockNumber.toString()),
    events.map(event => event.logIndex),
    events.map(event => event.transactionHash),
    events.map(event => event.eventName),
    events.map(event => event.args === null ? null : JSON.stringify(event.args)),
    events.map(event => JSON.stringify(event.topics)),
    events.map(event => event.data),
    events.map(event => event.blockTime),
  ]);
  return rows.filter(row => row.inserted).length;
}

/**
 * Trae los eventos nuevos del vault y los guarda en `vault_events`. Es reanudable (cursor en `vault_index_state`)
 * e idempotente: se puede llamar desde el cron, desde la API o en paralelo.
 */
export async function syncVaultEvents(settings: Settings, { budgetMs }: { budgetMs: number }) {
  const deadline = Date.now() + budgetMs;
  const { vault, deployedAt } = settings;
  try {
    const [latest, cursor] = await Promise.all([fuji.getBlockNumber(), readCursor(vault)]);
    const plan = planSync({ cursor, deployBlock: deployedAt, latest, tail: rpcRange() });
    const logs: VaultLog[] = [];
    let nextCursor = cursor;
    let explorerError: string | null = null;
    let complete = true;

    if (plan.explorer) {
      let partial: FetchResult;
      try {
        partial = await fetchExplorerLogs(vault, plan.explorer.from, plan.explorer.to, deadline);
      } catch (error) {
        explorerError = error instanceof Error ? error.message : "El explorador no respondió.";
        partial = await fetchRpcLogs(vault, plan.explorer.from, plan.explorer.to, deadline);
      }
      logs.push(...partial.logs);
      complete = partial.reached >= plan.explorer.to;
      if (partial.reached >= plan.explorer.from) nextCursor = partial.reached;
    }
    if (plan.rpc && complete && Date.now() < deadline) {
      // Los últimos bloques se releen la vez siguiente, así que si fallan no se pierde nada.
      const tail = await fetchRpcLogs(vault, plan.rpc.from, plan.rpc.to, deadline).catch(() => null);
      if (tail) logs.push(...tail.logs);
    }

    const inserted = await storeEvents(vault, logs);
    if (nextCursor !== null && nextCursor !== cursor) {
      await database().query(`INSERT INTO vault_index_state (vault_address, last_block) VALUES ($1, $2)
        ON CONFLICT (vault_address) DO UPDATE SET last_block = GREATEST(vault_index_state.last_block, EXCLUDED.last_block), updated_at = now()`,
      [vault, nextCursor.toString()]);
    }
    return {
      latestBlock: latest.toString(),
      indexedThrough: (nextCursor ?? deployedAt - BigInt(1)).toString(),
      complete,
      inserted,
      explorerError,
    };
  } catch (error) {
    if (missingTable(error)) throw new ApiError(503, "Aplicá la migración 003_vault_events.sql para indexar los eventos del vault.");
    throw error;
  }
}

export type StoredVaultEvent = {
  blockNumber: string;
  logIndex: number;
  txHash: Hex;
  eventName: string | null;
  args: Record<string, unknown> | null;
  blockTime: string | null;
};

export async function listVaultEvents(vault: Address, limit = 100): Promise<StoredVaultEvent[]> {
  try {
    const { rows } = await database().query<{
      block_number: string; log_index: number; tx_hash: Hex; event_name: string | null;
      args: Record<string, unknown> | null; block_time: Date | null;
    }>(`SELECT block_number, log_index, tx_hash, event_name, args, block_time FROM vault_events
      WHERE vault_address = $1 ORDER BY block_number DESC, log_index DESC LIMIT $2`, [vault, limit]);
    return rows.map(row => ({
      blockNumber: row.block_number, logIndex: row.log_index, txHash: row.tx_hash, eventName: row.event_name,
      args: row.args, blockTime: row.block_time?.toISOString() ?? null,
    }));
  } catch (error) {
    if (missingTable(error)) throw new ApiError(503, "Aplicá la migración 003_vault_events.sql para indexar los eventos del vault.");
    throw error;
  }
}
