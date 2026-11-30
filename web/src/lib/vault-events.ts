import { decodeEventLog, type Hex } from "viem";
import { vaultAbi } from "./vault-abi.ts";

/** Log del vault, venga del RPC o de la API del explorador. */
export type VaultLog = {
  blockNumber: bigint;
  logIndex: number;
  transactionHash: Hex;
  topics: Hex[];
  data: Hex;
  blockTime: Date | null;
};

export type DecodedVaultEvent = VaultLog & {
  eventName: string | null;
  args: Record<string, unknown> | null;
};

/** Formato de la API compatible con Etherscan (Routescan para Fuji). */
export type ExplorerLog = {
  address: string;
  topics: string[];
  data: string;
  blockNumber: string;
  timeStamp?: string;
  logIndex: string;
  transactionHash: string;
};

/** Esa API devuelve "0x" en lugar de "0x0" para el índice 0 y "" en lugar de "0x" para datos vacíos. */
function hexNumber(value: string | undefined) {
  if (!value || value === "0x") return BigInt(0);
  return BigInt(value);
}

export function normalizeExplorerLog(log: ExplorerLog): VaultLog {
  const time = log.timeStamp ? Number(hexNumber(log.timeStamp)) : null;
  return {
    blockNumber: hexNumber(log.blockNumber),
    logIndex: Number(hexNumber(log.logIndex)),
    transactionHash: log.transactionHash.toLowerCase() as Hex,
    topics: log.topics.filter(Boolean).map(topic => topic.toLowerCase() as Hex),
    data: (log.data && log.data !== "0x" ? log.data.toLowerCase() : "0x") as Hex,
    blockTime: time ? new Date(time * 1000) : null,
  };
}

/** Convierte bigint a string para guardar los argumentos como JSON. */
export function jsonSafe(value: unknown): unknown {
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map(jsonSafe);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, jsonSafe(item)]));
  }
  return value;
}

/** Decodifica con la ABI del vault. Un evento desconocido se guarda igual, con nombre nulo, para no perder la auditoría. */
export function decodeVaultLog(log: VaultLog): DecodedVaultEvent {
  try {
    const [signature, ...rest] = log.topics;
    if (!signature) return { ...log, eventName: null, args: null };
    const decoded = decodeEventLog({ abi: vaultAbi, data: log.data, topics: [signature, ...rest] });
    return { ...log, eventName: decoded.eventName, args: jsonSafe(decoded.args) as Record<string, unknown> };
  } catch {
    return { ...log, eventName: null, args: null };
  }
}

export type SyncPlan = {
  /** Tramo para la API del explorador, que no limita el rango de bloques. */
  explorer: { from: bigint; to: bigint } | null;
  /** Últimos bloques, por RPC, para no depender del atraso del explorador. */
  rpc: { from: bigint; to: bigint } | null;
  /** Hasta dónde se puede avanzar el cursor si el tramo del explorador se completa. */
  safeCursor: bigint;
};

/**
 * Planifica una sincronización. El cursor queda `tail` bloques atrás de la punta: esos bloques se vuelven a leer
 * la vez siguiente (la inserción es idempotente), así un atraso corto del explorador no deja eventos afuera.
 */
export function planSync({ cursor, deployBlock, latest, tail }: { cursor: bigint | null; deployBlock: bigint; latest: bigint; tail: bigint }): SyncPlan {
  const from = cursor === null ? deployBlock : cursor + BigInt(1);
  const start = from > deployBlock ? from : deployBlock;
  if (start > latest) return { explorer: null, rpc: null, safeCursor: cursor ?? deployBlock - BigInt(1) };
  const safeHead = latest - tail;
  const explorer = start <= safeHead ? { from: start, to: safeHead } : null;
  const rpcFrom = safeHead + BigInt(1) > start ? safeHead + BigInt(1) : start;
  const previous = cursor ?? deployBlock - BigInt(1);
  return {
    explorer,
    rpc: { from: rpcFrom, to: latest },
    safeCursor: explorer ? explorer.to : previous,
  };
}

/** Parte un rango en ventanas del tamaño que acepta el RPC (100 bloques en el RPC público de Fuji). */
export function blockWindows(from: bigint, to: bigint, size: bigint) {
  const windows: { from: bigint; to: bigint }[] = [];
  for (let start = from; start <= to; start += size) {
    const end = start + size - BigInt(1);
    windows.push({ from: start, to: end < to ? end : to });
  }
  return windows;
}
