const mode = process.env.NEXT_PUBLIC_MODE ?? "mock";

export const treasuryConfig = {
  mode,
  chainId: 43113,
  rpcUrl: process.env.NEXT_PUBLIC_RPC_URL?.trim() || "https://api.avax-test.network/ext/bc/C/rpc",
  tokenAddress: process.env.NEXT_PUBLIC_TOKEN_ADDRESS ?? "",
  vaultAddress: process.env.NEXT_PUBLIC_VAULT_ADDRESS ?? "",
  deployBlock: process.env.NEXT_PUBLIC_VAULT_DEPLOY_BLOCK ?? "",
  explorerUrl: "https://testnet.snowtrace.io",
  groupName: process.env.NEXT_PUBLIC_GROUP_NAME?.trim() || "Grupo Los Andes",
  /** Fuji uses the mARGt mock; the simulator shows ARGt. */
  tokenSymbol: process.env.NEXT_PUBLIC_TOKEN_SYMBOL?.trim() || (mode === "chain" ? "mARGt" : "ARGt"),
} as const;
