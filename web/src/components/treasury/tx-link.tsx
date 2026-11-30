import { ArrowUpRight } from "lucide-react";
import { shortAddress } from "@/lib/amount-format";
import { treasuryConfig } from "@/lib/config";
import { snowtraceTransaction } from "@/lib/intercompany";

type TxLinkProps = {
  hash?: string | null;
  /** Show the shortened hash instead of "Ver transacción". */
  showHash?: boolean;
  label?: string;
};

/** Link to a transaction in the explorer, or a dash when there is no valid hash yet. */
export function TxLink({ hash, showHash = false, label = "Ver transacción" }: TxLinkProps) {
  const url = snowtraceTransaction(hash ?? undefined, treasuryConfig.explorerUrl);
  if (!url || !hash) return <span aria-label="Sin transacción">—</span>;
  return <a className="row-link" href={url} target="_blank" rel="noreferrer" title={hash}>
    {showHash ? <span className="font-mono">{shortAddress(hash, 4)}</span> : label} <ArrowUpRight size={12}/>
  </a>;
}
