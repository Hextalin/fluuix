"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { ArrowUpRight, Bot, CircleCheck, Hourglass, TriangleAlert } from "lucide-react";
import type { ChainSnapshot } from "@/lib/intercompany-api";
import { readSettlements } from "@/lib/intercompany-client";
import { treasuryConfig } from "@/lib/config";
import { accountHealth, activityFromEvents, balanceHistory, cashDays, compactAmount, intercompanyPositions, loanTotals, median, type Position } from "@/lib/treasury-view";
import { ActivityTable } from "./treasury/activity-table";
import { ChainRegister } from "./treasury/chain-register";
import { EntityAvatar } from "./treasury/entity-avatar";
import { HealthBar, HealthLabel } from "./treasury/health-bar";
import { Money } from "./treasury/money";
import { Sparkline } from "./treasury/sparkline";
import { useAutomationRuns, useVaultEvents } from "./treasury/use-treasury-data";

const token = treasuryConfig.tokenSymbol;
const secondsFormat = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const clockTime = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

function Kpi({ label, children, foot, dark = false }: { label: string; children: ReactNode; foot: ReactNode; dark?: boolean }) {
  return <article className={dark ? "grid content-between gap-3 rounded-xl bg-forest p-4 text-cream" : "grid content-between gap-3 rounded-xl border border-line bg-surface p-4"}>
    <span className={dark ? "text-[10px] text-[#a6bda0]" : "text-[10px] text-sage"}>{label}</span>
    <div className="min-h-9">{children}</div>
    <span className={dark ? "text-[10px] text-[#a6bda0]" : "text-[10px] text-sage"}>{foot}</span>
  </article>;
}

/** "le debe 1,5 M a Central" or "prestó 3,2 M": the most relevant counterparty in one line. */
export function positionLine(position?: Position) {
  if (!position) return null;
  const [owes] = position.owes;
  const [lent] = position.lent;
  if (owes && (!lent || owes.amount >= lent.amount)) return `le debe ${compactAmount(owes.amount)} a ${owes.name}${position.owes.length > 1 ? ` y a ${position.owes.length - 1} más` : ""}`;
  if (lent) return `le prestó ${compactAmount(lent.amount)} a ${lent.name}${position.lent.length > 1 ? ` y a ${position.lent.length - 1} más` : ""}`;
  return null;
}

type Attention = { id: string; icon: ReactNode; title: string; detail: string; href: string; action: string };

/** Group view on Fuji: how much cash and where, what needs a decision today, and what happened. */
export function GroupOverview({ snapshot, automationPanel, version = 0 }: { snapshot: ChainSnapshot; automationPanel?: ReactNode; version?: number }) {
  const events = useVaultEvents(version);
  const runs = useAutomationRuns(Boolean(automationPanel), version);
  const [settlements] = useState(() => readSettlements(snapshot.vault));
  const [now] = useState(() => new Date());

  const names = useMemo(() => new Map(snapshot.operativas.map(account => [account.id, account.nombre])), [snapshot.operativas]);
  const positions = useMemo(() => intercompanyPositions(snapshot.operations), [snapshot.operations]);
  const loans = loanTotals(snapshot.operations);
  const total = snapshot.operativas.reduce((sum, account) => sum + BigInt(account.saldo), BigInt(0));
  const eventList = events.status === "ready" ? events.events : null;
  const history = eventList ? balanceHistory(total, eventList, 30, now).map(point => point.balance) : null;
  // The group's median (server, migration 005) wins over what this browser measured.
  const settlement = snapshot.settlement ? snapshot.settlement.medianMs / 1000 : median(settlements.map(item => item.seconds));
  const settlementFoot = snapshot.settlement
    ? `Mediana de ${snapshot.settlement.count === 1 ? "el último movimiento" : `los últimos ${snapshot.settlement.count} movimientos`} del grupo`
    : `Mediana de ${settlements.length === 1 ? "tu último movimiento" : `tus últimos ${settlements.length} movimientos`}, medida en este navegador`;
  const netLines = [...positions.entries()].filter(([, position]) => position.net !== BigInt(0))
    .sort(([, a], [, b]) => (b.net < 0 ? -b.net : b.net) > (a.net < 0 ? -a.net : a.net) ? 1 : -1).slice(0, 3);

  const attention: Attention[] = [];
  for (const run of runs) {
    if (run.status === "scheduled" && run.loan) attention.push({
      id: run.id, icon: <Bot size={16}/>, title: `El agente propone prestar ${compactAmount(run.loan.amount)} ${token} a ${run.loan.destinationName}`,
      detail: `Desde ${run.loan.sourceName}. Se ejecuta a las ${run.executeAt ? clockTime.format(new Date(run.executeAt)) : "—"} si nadie lo veta.`, href: "#automatizacion", action: "Ver propuesta",
    });
    if (run.status === "submitted") attention.push({ id: run.id, icon: <Hourglass size={16}/>, title: "Un préstamo del agente se está procesando en Fuji", detail: run.explanation, href: "#automatizacion", action: "Ver" });
  }
  for (const account of snapshot.operativas) {
    if (accountHealth(account).state === "low") attention.push({
      id: `low-${account.id}`, icon: <TriangleAlert size={16}/>, title: `${account.nombre} está bajo su mínimo`,
      detail: `Tiene ${compactAmount(account.saldo)} de un mínimo de ${compactAmount(account.minimo)} ${token}.`, href: "/mover", action: "Mover caja",
    });
  }
  const open = snapshot.operations.filter(op => op.status === "pending" || op.status === "submitted");
  if (open.length) attention.push({
    id: "open", icon: <Hourglass size={16}/>, title: open.length === 1 ? "1 movimiento quedó sin conciliar" : `${open.length} movimientos quedaron sin conciliar`,
    detail: "Se preparó en Fluuix pero no se confirmó en Fuji. Podés verificarlo con su hash.", href: "/mover", action: "Revisar",
  });

  return <>
    <section className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Indicadores del grupo">
      <Kpi dark label="Caja del grupo" foot={history ? "Últimos 30 días, según los eventos del vault" : `${snapshot.operativas.length} operativas en el vault`}>
        <div className="flex items-end justify-between gap-3">
          <strong className="text-2xl font-medium"><Money value={total} decimals={2}/></strong>
          {history && <Sparkline values={history} className="text-lime" label="Evolución de la caja del grupo en los últimos 30 días"/>}
        </div>
      </Kpi>
      <Kpi label="Posición intercompany" foot="Préstamos confirmados: positivo es a cobrar">
        {netLines.length ? <ul className="grid gap-0.5 text-xs">{netLines.map(([id, position]) => <li key={id} className="flex justify-between gap-2">
          <span className="truncate">{names.get(id) ?? `Operativa ${id}`}</span>
          <strong className={position.net > 0 ? "font-medium text-positive tabular-nums" : "font-medium text-warning tabular-nums"}>{position.net > 0 ? "+" : ""}{compactAmount(position.net)}</strong>
        </li>)}</ul> : <span className="text-xs text-sage">Sin préstamos entre sociedades.</span>}
      </Kpi>
      <Kpi label="Préstamos intercompany" foot="Capital prestado entre sociedades, conciliado en Fuji">
        <strong className="text-2xl font-medium tabular-nums">{loans.count}</strong>
        {loans.count > 0 && <span className="ml-2 text-xs text-sage">· {compactAmount(loans.capital)} {token}</span>}
      </Kpi>
      <Kpi label="Liquidación medida" foot={settlement === null ? <>Se mide en tu próximo movimiento. <Link className="underline" href="/mover">Mover caja</Link></> : settlementFoot}>
        <strong className="text-2xl font-medium tabular-nums">{settlement === null ? "—" : `${settlement < 0.1 ? "< 0,1" : secondsFormat.format(settlement)} s`}</strong>
      </Kpi>
    </section>

    <div className="mb-7 grid items-start gap-5 lg:grid-cols-[minmax(0,1.7fr)_minmax(280px,1fr)]">
      <section className="rounded-xl border border-line bg-surface" aria-labelledby="accounts-title">
        <div className="flex items-baseline justify-between gap-3 px-5 pt-4 pb-2">
          <h2 id="accounts-title" className="text-sm font-medium text-ink">Sociedades</h2>
          <span className="text-[10px] text-sage">Saldo, objetivo y mínimo del vault</span>
        </div>
        <ul>{snapshot.operativas.map(account => {
          const health = accountHealth(account);
          const days = eventList ? cashDays(account.id, BigInt(account.saldo), eventList, now) : null;
          const context = [days !== null && `~${days} ${days === 1 ? "día" : "días"} de caja`, positionLine(positions.get(account.id))].filter(Boolean).join(" · ");
          return <li key={account.id} className="border-t border-line first:border-t-0">
            <Link href={`/sociedades?id=${account.id}`} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-5 py-3.5 hover:bg-tint/50">
              <EntityAvatar id={account.id} name={account.nombre} className="row-span-2"/>
              <span className="truncate text-xs font-medium text-ink">{account.nombre}</span>
              <strong className="text-right text-sm font-medium text-ink"><Money value={account.saldo}/></strong>
              <span className="grid gap-1.5">
                <HealthBar health={health} label={`Saldo de ${account.nombre} respecto a su objetivo`}/>
                {context && <span className="truncate text-[10px] text-sage">{context}</span>}
              </span>
              <span className="text-right"><HealthLabel health={health}/></span>
            </Link>
          </li>;
        })}</ul>
      </section>

      <section className="rounded-xl border border-line bg-surface p-5" aria-labelledby="attention-title">
        <h2 id="attention-title" className="mb-3 text-sm font-medium text-ink">Requiere tu atención</h2>
        {attention.length ? <ul className="grid gap-2">{attention.map(item => <li key={item.id} className="rounded-lg border border-line p-3">
          <div className="flex gap-2.5">
            <span className="mt-0.5 text-moss">{item.icon}</span>
            <div className="grid min-w-0 gap-1">
              <strong className="text-xs font-medium text-ink">{item.title}</strong>
              <span className="text-[11px] leading-relaxed text-sage">{item.detail}</span>
              {item.href.startsWith("#") ? <a className="row-link w-fit" href={item.href}>{item.action} <ArrowUpRight size={12}/></a> : <Link className="row-link w-fit" href={item.href}>{item.action} <ArrowUpRight size={12}/></Link>}
            </div>
          </div>
        </li>)}</ul> : <div className="flex gap-2.5 rounded-lg bg-tint p-3 text-xs text-ink">
          <CircleCheck size={16} className="mt-0.5 shrink-0 text-positive"/>
          <span>Todo en orden. Ninguna sociedad está bajo su mínimo, no hay propuestas del agente esperando y todos los movimientos están conciliados.</span>
        </div>}
      </section>
    </div>

    {automationPanel && <div id="automatizacion" className="scroll-mt-6">{automationPanel}</div>}

    {eventList ? <ActivityTable rows={activityFromEvents(eventList, names, snapshot.operations)} warning={events.status === "ready" ? events.warning : undefined}/>
      : <>
        <ChainRegister operations={snapshot.operations}/>
        {events.status === "unavailable" && <p className="-mt-4 mb-6 text-[11px] text-sage">{events.reason}</p>}
      </>}
  </>;
}
