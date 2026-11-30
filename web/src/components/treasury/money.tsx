import { treasuryConfig } from "@/lib/config";
import { formatArgt } from "@/lib/treasury-rail";
import { cn } from "@/lib/utils";

type MoneyProps = {
  /** Base units (18 decimals), as a decimal string or bigint. */
  value: string | bigint;
  /** Token symbol; `null` hides it. Defaults to the configured token. */
  token?: string | null;
  /** Maximum decimals to show. */
  decimals?: number;
  className?: string;
};

/** Amount in Argentine format with tabular figures, so columns and counters do not jump. */
export function Money({ value, token = treasuryConfig.tokenSymbol, decimals = 2, className }: MoneyProps) {
  return <span className={cn("whitespace-nowrap tabular-nums", className)}>
    {formatArgt(value.toString(), decimals)}
    {token && <> <small>{token}</small></>}
  </span>;
}
