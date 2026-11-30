"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ArrowDownUp, ArrowLeft } from "lucide-react";
import type { ChainSnapshot } from "@/lib/intercompany-api";
import { api, RequestError } from "@/lib/intercompany-client";
import { treasuryConfig } from "@/lib/config";
import { accountHealth, activityFromEvents, balanceHistory, cashDays, compactAmount, intercompanyPositions, type Counterparty } from "@/lib/treasury-view";
import { Loading } from "./chain-intercompany";
import { ConnectWallet } from "./shell/connect-wallet";
import { useShell } from "./shell/shell-context";
import { ActivityTable } from "./treasury/activity-table";
import { ChainRegister } from "./treasury/chain-register";
import { EntityAvatar } from "./treasury/entity-avatar";
import { HealthBar, HealthLabel } from "./treasury/health-bar";
import { Money } from "./treasury/money";
import { Sparkline } from "./treasury/sparkline";
import { useVaultEvents } from "./treasury/use-treasury-data";

const token = treasuryConfig.tokenSymbol;

function Heading({ title }: { title: string }) {
  return <div className="dashboard-heading"><div>
    <Link href="/dashboard" className="mb-3 inline-flex items-center gap-1.5 text-[11px] text-moss hover:underline"><ArrowLeft size={13}/> Vista del grupo</Link>
    <span className="eyebrow block">FLUUIX / SOCIEDAD</span>
    <h1>{title}</h1>
  </div></div>;
}

function Counterparties({ title, items, empty }: { title: string; items: Counterparty[]; empty: string }) {
  return <div className="grid gap-1.5">
    <span className="text-[10px] text-sage">{title}</span>
    {items.length ? <ul className="grid gap-1">{items.map(item => <li key={item.id} className="flex justify-between gap-3 text-xs">
      <Link href={`/sociedades?id=${item.id}`} className="truncate hover:underline">{item.name}</Link>
      <strong className="font-medium"><Money value={item.amount}/></strong>
    </li>)}</ul> : <span className="text-xs text-sage">{empty}</span>}
  </div>;
}

/** One company: balance and thresholds, intercompany position, its loans and its activity. */
export default function EntityDetail() {
  const id = Number(useSearchParams().get("id"));
  const { chain, session, sessionStatus } = useShell();
  if (!chain) return <>
    <Heading title="Detalle de la sociedad"/>
    <div className="rail-form-panel max-w-2xl text-xs leading-relaxed text-ink">
      El detalle por sociedad usa los saldos y el registro del vault en Avalanche Fuji. En la demo simulada, los saldos y umbrales de cada operativa están en <Link className="underline" href="/operativas">Operativas</Link>.
    </div>
  </>;
  if (!Number.isSafeInteger(id) || id < 0) return <><Heading title="Sociedad"/><p className="form-error">Elegí una sociedad desde la vista del grupo.</p></>;
  if (sessionStatus === "loading") return <><Heading title="Sociedad"/><Loading view="dashboard"/></>;
  if (!session) return <><Heading title="Sociedad"/><ConnectWallet/></>;
  return <ConnectedEntity key={`${session.wallet}:${id}`} id={id}/>;
}

function ConnectedEntity({ id }: { id: number }) {
  const { signedOut } = useShell();
  const events = useVaultEvents();
  const [snapshot, setSnapshot] = useState<ChainSnapshot | null>(null);
  const [error, setError] = useState("");
  const [now] = useState(() => new Date());

  useEffect(() => {
    let active = true;
    api<ChainSnapshot>().then(data => { if (active) setSnapshot(data); }).catch(error => {
      if (!active) return;
      if (error instanceof RequestError && error.status === 401) signedOut();
      setError(error instanceof Error ? error.message : "No se pudo leer el vault en Fuji.");
    });
    return () => { active = false; };
  }, [signedOut]);

  const positions = useMemo(() => snapshot ? intercompanyPositions(snapshot.operations) : null, [snapshot]);
  if (error) return <><Heading title="Sociedad"/><p className="form-error" role="alert">{error}</p></>;
  if (!snapshot || !positions) return <><Heading title="Sociedad"/><Loading view="dashboard"/></>;
  const account = snapshot.operativas.find(item => item.id === id);
  if (!account) return <><Heading title="Sociedad"/><p className="form-error">No hay una operativa activa con ese número en el vault.</p></>;

  const health = accountHealth(account);
  const position = positions.get(id);
  const eventList = events.status === "ready" ? events.events : null;
  const balance = BigInt(account.saldo);
  const days = eventList ? cashDays(id, balance, eventList, now) : null;
  const history = eventList ? balanceHistory(balance, eventList, 30, now, id).map(point => point.balance) : null;
  const names = new Map(snapshot.operativas.map(item => [item.id, item.nombre]));
  const operations = snapshot.operations.filter(op => op.sourceId === id || op.destinationId === id);
  const activity = eventList ? activityFromEvents(eventList, names, snapshot.operations).filter(row => row.accounts.includes(id)) : null;

  return <>
    <Heading title={account.nombre}/>
    <div className="mb-6 grid items-start gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(260px,1fr)]">
      <section className="grid gap-4 rounded-xl border border-line bg-surface p-5" aria-label="Saldo y umbrales">
        <div className="flex items-start gap-3">
          <EntityAvatar id={id} name={account.nombre}/>
          <div className="grid gap-0.5">
            <span className="text-[10px] text-sage">{id === 0 ? "Caja central del grupo" : `Operativa ${String(id).padStart(2, "0")}`}</span>
            <strong className="text-3xl font-medium text-ink"><Money value={account.saldo}/></strong>
          </div>
          {history && <Sparkline values={history} className="ml-auto text-positive" label={`Saldo de ${account.nombre} en los últimos 30 días`}/>}
        </div>
        <HealthBar health={health} label={`Saldo de ${account.nombre} respecto a su objetivo`}/>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] text-sage">
          <HealthLabel health={health}/>
          <span>Mínimo <strong className="font-medium text-ink"><Money value={account.minimo}/></strong></span>
          <span>Objetivo <strong className="font-medium text-ink"><Money value={account.objetivo}/></strong></span>
          {days !== null && <span>~{days} {days === 1 ? "día" : "días"} de caja según los pagos de los últimos 30 días</span>}
        </div>
        <Link href="/mover" className="button button-dark w-fit"><ArrowDownUp size={15}/> Mover caja</Link>
      </section>
      <section className="grid gap-4 rounded-xl border border-line bg-surface p-5" aria-label="Posición intercompany">
        <div>
          <span className="text-[10px] text-sage">Posición intercompany neta</span>
          <strong className={`block text-2xl font-medium tabular-nums ${!position || position.net === BigInt(0) ? "text-ink" : position.net > 0 ? "text-positive" : "text-warning"}`}>
            {position && position.net > 0 ? "+" : ""}{compactAmount(position?.net ?? BigInt(0))} <small className="text-xs text-sage">{token}</small>
          </strong>
          <span className="text-[10px] text-sage">Préstamos confirmados. Positivo es a cobrar.</span>
        </div>
        <Counterparties title="Le prestó a" items={position?.lent ?? []} empty="No le prestó a otras sociedades."/>
        <Counterparties title="Le debe a" items={position?.owes ?? []} empty="No tiene préstamos de otras sociedades."/>
      </section>
    </div>
    <ChainRegister operations={operations} title={`Movimientos intercompany de ${account.nombre}`} description="Lo que se preparó en Fluuix con esta sociedad como origen o destino."/>
    {activity ? <ActivityTable rows={activity} title={`Actividad de ${account.nombre} en el vault`}/>
      : events.status === "unavailable" && <p className="-mt-4 mb-6 text-[11px] text-sage">{events.reason}</p>}
  </>;
}
