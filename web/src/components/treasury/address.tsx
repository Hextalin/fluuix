"use client";

import { useState } from "react";
import { ArrowUpRight, Check, Copy } from "lucide-react";
import { shortAddress } from "@/lib/amount-format";
import { treasuryConfig } from "@/lib/config";
import { cn } from "@/lib/utils";

type AddressProps = {
  address: string;
  /** Characters kept at each end. */
  visible?: number;
  copy?: boolean;
  explorer?: boolean;
  className?: string;
};

/** A shortened address with the full one in the tooltip, a copy button and a link to the explorer. */
export function Address({ address, visible = 4, copy = true, explorer = true, className }: AddressProps) {
  const [copied, setCopied] = useState(false);

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch { /* The address stays visible in the tooltip. */ }
  }

  return <span className={cn("inline-flex items-center gap-1 align-middle", className)}>
    <span className="font-mono tracking-tight" title={address}>{shortAddress(address, visible)}</span>
    {copy && <button type="button" onClick={() => void copyAddress()} className="grid size-5 place-items-center rounded text-moss hover:bg-tint" aria-label={copied ? "Dirección copiada" : "Copiar dirección"} title={copied ? "Copiada" : "Copiar"}>
      {copied ? <Check size={12}/> : <Copy size={12}/>}
    </button>}
    {explorer && <a href={`${treasuryConfig.explorerUrl}/address/${address}`} target="_blank" rel="noreferrer" className="grid size-5 place-items-center rounded text-moss hover:bg-tint" aria-label="Ver la dirección en Snowtrace" title="Ver en Snowtrace">
      <ArrowUpRight size={12}/>
    </a>}
  </span>;
}
