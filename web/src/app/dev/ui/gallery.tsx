"use client";

import type { ReactNode } from "react";
import { Address } from "@/components/treasury/address";
import { AmountInput } from "@/components/treasury/amount-input";
import { Money } from "@/components/treasury/money";
import { NetworkFee } from "@/components/treasury/network-fee";
import { ReconciliationChecks } from "@/components/treasury/reconciliation-checks";
import { StatusBadge } from "@/components/treasury/status-badge";
import { StepList } from "@/components/treasury/step-list";
import { TxExplainer, TxProgress, type TxState } from "@/components/treasury/tx-progress";
import { TxLink } from "@/components/treasury/tx-link";
import { passedChecks } from "@/lib/intercompany-api";

const unit = BigInt("1000000000000000000");
const wallet = "0x3f1c2b9e8a7d6c5b4a39281706f5e4d3c2b1a91c";
const hash = "0xc7f2d92f022d56b5868be55b4c7b16e13408402b2e7333253f07691c1e5c98fd";
const fee = BigInt("2100000000000000");
const base: TxState = { summary: "Préstamo · Caja central → Palermo · 1,5 mARGt · 5% TNA", phase: "prepare", checks: [] };
const transactions: [string, TxState][] = [
  ["Preparando", base],
  ["Esperando la firma", { ...base, phase: "sign", reference: "FLX:7c1e0000-0000-4000-8000-000000000001", estimatedFee: fee }],
  ["Firma rechazada", { ...base, phase: "sign", reference: "FLX:7c1e…", error: { phase: "sign", message: "Rechazaste la firma en la wallet. El movimiento quedó registrado sin enviar; podés prepararlo de nuevo." } }],
  ["Esperando bloque", { ...base, phase: "confirm", reference: "FLX:7c1e…", hash }],
  ["Conciliando", { ...base, phase: "reconcile", reference: "FLX:7c1e…", hash, confirmation: { block: BigInt(60812334), seconds: 1.4, fee, reverted: false }, checks: passedChecks("transaction") }],
  ["Conciliado", { ...base, phase: "done", settled: "confirmed", reference: "FLX:7c1e…", hash, confirmation: { block: BigInt(60812334), seconds: 1.4, fee, reverted: false }, checks: passedChecks("confirmed") }],
  ["Revertido", { ...base, phase: "done", settled: "reverted", reference: "FLX:7c1e…", hash, confirmation: { block: BigInt(60812334), seconds: 1.2, fee, reverted: true }, checks: passedChecks("reverted") }],
];

function Block({ title, children }: { title: string; children: ReactNode }) {
  return <section className="grid gap-3 border-t border-line pt-6">
    <h2 className="text-xs font-medium tracking-wider text-moss uppercase">{title}</h2>
    {children}
  </section>;
}

export default function Gallery() {
  return <main className="min-h-screen bg-canvas px-8 py-10 text-ink">
    <div className="mx-auto grid max-w-5xl gap-8">
      <header>
        <span className="eyebrow">FLUUIX / DEV</span>
        <h1 className="mt-2 text-2xl font-medium">Componentes de Treasury Rail</h1>
        <p className="mt-1 text-xs text-sage">Solo en desarrollo. Datos de ejemplo.</p>
      </header>

      <Block title="Money">
        <div className="flex flex-wrap items-baseline gap-6 text-sm">
          <Money value={BigInt(10_000_000) * unit}/>
          <Money value={(unit * BigInt(15)) / BigInt(10)} decimals={18}/>
          <Money value="1" decimals={18} token="ARGt"/>
          <Money value={BigInt(-2500) * unit} token={null}/>
          <span className="text-3xl"><Money value={BigInt(12_450_000) * unit}/></span>
        </div>
      </Block>

      <Block title="AmountInput (dentro de un panel del formulario viejo)">
        <div className="rail-form-panel max-w-md">
          <label>Capital en mARGt<AmountInput name="demo-amount" placeholder="500.000" available={((unit * BigInt(95)) / BigInt(10)).toString()}/></label>
          <label>Sin saldo disponible<AmountInput name="demo-amount-2" defaultValue="1250000,5"/></label>
        </div>
      </Block>

      <Block title="Address y TxLink">
        <div className="flex flex-wrap items-center gap-6 text-xs">
          <Address address={wallet}/>
          <Address address={wallet} visible={6} copy={false}/>
          <TxLink hash={hash}/>
          <TxLink hash={hash} showHash/>
          <TxLink hash={null}/>
        </div>
      </Block>

      <Block title="StatusBadge">
        <div className="flex flex-wrap gap-2">
          {(["pending", "submitted", "confirmed", "reverted"] as const).map(status => <StatusBadge key={status} kind="operation" status={status}/>)}
        </div>
        <div className="flex flex-wrap gap-2">
          {(["scheduled", "submitted", "confirmed", "reverted", "vetoed", "skipped"] as const).map(status => <StatusBadge key={status} kind="run" status={status}/>)}
        </div>
      </Block>

      <Block title="StepList">
        <div className="max-w-md">
          <StepList steps={[
            { id: "a", title: "Hecho", state: "done", detail: "Con detalle." },
            { id: "b", title: "En curso", state: "current", detail: "Esperando la wallet…" },
            { id: "c", title: "Con error", state: "error", detail: "Algo salió mal." },
            { id: "d", title: "Pendiente", state: "todo" },
            { id: "e", title: "Salteado", state: "skipped", detail: "No aplica." },
          ]}/>
        </div>
      </Block>

      <Block title="NetworkFee y ReconciliationChecks">
        <p className="text-xs"><NetworkFee fee={fee}/></p>
        <div className="max-w-md"><ReconciliationChecks passed={passedChecks("transaction")} open/></div>
      </Block>

      <Block title="TxProgress">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="grid gap-1"><small className="text-[10px] text-sage">Antes del primer movimiento</small><TxExplainer/></div>
          {transactions.map(([label, tx]) => <div key={label} className="grid gap-1"><small className="text-[10px] text-sage">{label}</small><TxProgress tx={tx} onClose={() => undefined}/></div>)}
        </div>
      </Block>
    </div>
  </main>;
}
