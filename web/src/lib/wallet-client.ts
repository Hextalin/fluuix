import { createPublicClient, createWalletClient, custom, type EIP1193Provider, type WalletClient } from "viem";
import { avalancheFuji } from "viem/chains";

export class WalletUnavailableError extends Error {
  constructor() { super("No encontramos una wallet en este navegador."); }
}

function provider() {
  const injected = typeof window === "undefined" ? undefined : (window as Window & { ethereum?: EIP1193Provider }).ethereum;
  if (!injected) throw new WalletUnavailableError();
  return injected;
}

/** Browser wallet (Core, MetaMask or any EIP-1193 provider) pointed at Fuji. */
export function getWallet() {
  return createWalletClient({ chain: avalancheFuji, transport: custom(provider(), { retryCount: 0 }) });
}

/**
 * Reads through the same wallet provider (gas estimates and receipts), so the browser does not
 * depend on a public RPC. Polls every 250 ms to measure the confirmation time closely.
 */
export function getReader() {
  return createPublicClient({ chain: avalancheFuji, transport: custom(provider(), { retryCount: 1 }), pollingInterval: 250 });
}

/** First numeric RPC error code in the error or its causes (viem wraps provider errors). */
export function walletErrorCode(error: unknown): number | undefined {
  for (let current = error, depth = 0; current && typeof current === "object" && depth < 6; depth++) {
    const { code, cause } = current as { code?: unknown; cause?: unknown };
    if (typeof code === "number") return code;
    current = cause;
  }
  return undefined;
}

export function isUserRejection(error: unknown) {
  return walletErrorCode(error) === 4001 || (error instanceof Error && error.name === "UserRejectedRequestError");
}

/** Switch to Fuji, adding the network first if the wallet does not know it (EIP-3085). */
export async function ensureFuji(wallet: WalletClient) {
  if (await wallet.getChainId() === avalancheFuji.id) return;
  try {
    await wallet.switchChain({ id: avalancheFuji.id });
  } catch (error) {
    if (walletErrorCode(error) !== 4902) throw error;
    await wallet.addChain({ chain: avalancheFuji });
    await wallet.switchChain({ id: avalancheFuji.id });
  }
}
