"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Bot, CircleCheck, CircleX, ExternalLink, KeyRound, LifeBuoy, LoaderCircle, MonitorPlay, RefreshCw, ShieldAlert, Wand2 } from "lucide-react";
import { treasuryConfig } from "@/lib/config";
import { PRESENTER_CHANNEL, presenterScript, railStateFromAccounts, type PresenterMessage } from "@/lib/presenter";
import { formatArgt } from "@/lib/treasury-rail";
import { cn } from "@/lib/utils";
import { TxLink } from "./treasury/tx-link";

type Account = { id: number; nombre: string; saldo: string; minimo: string; objetivo: string };
type Step = { kind: "transfer"; from: number; to: number; amount: string } | { kind: "deposit"; to: number; amount: string } | { kind: "withdraw"; from: number; amount: string };
type Status = {
  wallet: string;
  accounts: Account[];
  targets: Record<string, string>;
  plan: Step[];
  checks: { id: string; label: string; ok: boolean; detail: string }[];
};
type Prepared = { transactions: { step: Step | { kind: "faucet" | "approve" }; hash: string }[]; accounts: Account[] };

const KEY = "fluuix-presentador-clave";
const SNAPSHOT = "fluuix-presentador-snapshot";
const token = treasuryConfig.tokenSymbol;

class PresenterError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

async function call<T>(path: string, key: string, method: "GET" | "POST" = "GET"): Promise<T> {
  const response = await fetch(`/api/presentador/${path}`, {
    method, cache: "no-store",
    headers: { Authorization: `Bearer ${key}`, ...(method === "POST" && { "Content-Type": "application/json" }) },
    ...(method === "POST" && { body: "{}" }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new PresenterError(response.status, data.error ?? "El servidor no respondió.");
  return data as T;
}

function Card({ title, icon, children, aside }: { title: string; icon: ReactNode; children: ReactNode; aside?: ReactNode }) {
  return <section className="rounded-xl border border-line bg-surface p-5">
    <div className="mb-4 flex items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 text-sm font-medium text-ink"><span className="text-moss">{icon}</span>{title}</h2>
      {aside}
    </div>
    {children}
  </section>;
}

const button = "inline-flex items-center justify-center gap-2 rounded-md px-3.5 py-2 text-xs font-medium disabled:opacity-50";
const primary = cn(button, "bg-forest text-cream hover:bg-deep");
const secondary = cn(button, "border border-line bg-white text-ink hover:bg-tint");

function describeStep(step: Step | { kind: "faucet" | "approve" }, names: Map<number, string>) {
  const name = (id: number) => names.get(id) ?? `Operativa ${id}`;
  switch (step.kind) {
    case "transfer": return `Mover ${formatArgt(step.amount)} ${token} de ${name(step.from)} a ${name(step.to)}`;
    case "deposit": return `Depositar ${formatArgt(step.amount)} ${token} en ${name(step.to)}`;
    case "withdraw": return `Retirar ${formatArgt(step.amount)} ${token} de ${name(step.from)} a la wallet de demo`;
    case "faucet": return `Pedir ${token} al faucet`;
    case "approve": return "Autorizar al vault a tomar los tokens del depósito";
  }
}

/** Presenter mode (UI-06): checklist, scenario, script control, agent and plan B for the live demo. */
export default function PresenterPanel() {
  const [key, setKey] = useState("");
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [projected, setProjected] = useState<{ path: string; step: number | null; at: number } | null>(null);
  const channel = useRef<BroadcastChannel | null>(null);

  const send = useCallback((message: PresenterMessage) => channel.current?.postMessage(message), []);

  useEffect(() => {
    const stored = sessionStorage.getItem(KEY);
    if (!stored) return;
    const timer = window.setTimeout(() => setKey(stored), 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const bc = new BroadcastChannel(PRESENTER_CHANNEL);
    channel.current = bc;
    bc.onmessage = ({ data }: MessageEvent<PresenterMessage>) => {
      if (data.type === "hello") setProjected({ path: data.path, step: data.step, at: Date.now() });
    };
    bc.postMessage({ type: "ping" } satisfies PresenterMessage);
    return () => { bc.close(); channel.current = null; };
  }, []);

  const load = useCallback(async (current: string) => {
    setLoading(true);
    setError("");
    try {
      const data = await call<Status>("estado", current);
      setStatus(data);
      localStorage.setItem(SNAPSHOT, JSON.stringify({ accounts: data.accounts, at: new Date().toISOString() }));
    } catch (error) {
      if (error instanceof PresenterError && error.status === 401) {
        sessionStorage.removeItem(KEY);
        setKey("");
      }
      setError(error instanceof Error ? error.message : "No se pudo leer el estado.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!key) return;
    const timer = window.setTimeout(() => void load(key), 0);
    return () => window.clearTimeout(timer);
  }, [key, load]);

  function unlock(event: FormEvent) {
    event.preventDefault();
    sessionStorage.setItem(KEY, draft.trim());
    setKey(draft.trim());
    setDraft("");
  }

  async function prepare() {
    setPreparing(true);
    setError("");
    try {
      setPrepared(await call<Prepared>("escenario", key, "POST"));
      await load(key);
      send({ type: "refresh" });
    } catch (error) {
      setError(error instanceof Error ? error.message : "No se pudo preparar el escenario.");
    } finally {
      setPreparing(false);
    }
  }

  function planB() {
    const raw = localStorage.getItem(SNAPSHOT);
    const accounts: Account[] | undefined = status?.accounts ?? (raw ? JSON.parse(raw).accounts : undefined);
    if (!accounts?.length) {
      setError("No hay saldos guardados para el plan B. Abrí este panel con Fuji funcionando al menos una vez.");
      return;
    }
    send({ type: "planB", state: railStateFromAccounts(accounts) });
  }

  const goto = (step: number) => send({ type: "goto", path: presenterScript[step].path, step });
  const current = projected?.step ?? null;
  const names = new Map(status?.accounts.map(account => [account.id, account.nombre]));
  const connected = projected !== null;

  if (!key) return <main className="grid min-h-screen place-items-center bg-canvas px-6">
    <form onSubmit={unlock} className="w-full max-w-sm rounded-xl border border-line bg-surface p-6">
      <span className="eyebrow">FLUUIX / MODO PRESENTACIÓN</span>
      <h1 className="mt-2 mb-1 text-xl font-medium text-ink">Panel del presentador</h1>
      <p className="mb-5 text-xs leading-relaxed text-sage">Prepara la demo en el vault de Fuji y controla la pestaña que se proyecta. Necesita la clave <code>PRESENTER_SECRET</code> del deploy.</p>
      <label className="grid gap-1.5 text-[11px] text-moss">Clave del presentador
        <input type="password" value={draft} onChange={event => setDraft(event.target.value)} required minLength={16} autoComplete="off" className="rounded-md border border-line bg-white px-3 py-2 text-sm text-ink outline-none focus:ring-2 focus:ring-ring"/>
      </label>
      {error && <p className="mt-3 text-xs text-danger">{error}</p>}
      <button className={cn(primary, "mt-4 w-full")}><KeyRound size={14}/> Entrar</button>
    </form>
  </main>;

  return <main className="min-h-screen bg-canvas px-6 py-8 text-ink">
    <div className="mx-auto grid max-w-6xl gap-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="eyebrow">FLUUIX / MODO PRESENTACIÓN</span>
          <h1 className="mt-1.5 text-2xl font-medium">Panel del presentador</h1>
          <p className="mt-1 text-xs text-sage">Abrí la pestaña proyectada en este mismo navegador y manejala desde acá.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className={secondary} onClick={() => void load(key)} disabled={loading}>{loading ? <LoaderCircle size={14} className="spin"/> : <RefreshCw size={14}/>} Revisar de nuevo</button>
          <button className={primary} onClick={() => window.open("/?presentacion=1", "fluuix-proyectada")}><MonitorPlay size={14}/> Abrir pestaña proyectada</button>
        </div>
      </header>

      {error && <p className="rounded-lg bg-danger-soft px-4 py-3 text-xs text-danger" role="alert">{error}</p>}

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <div className="grid gap-5">
          <Card title="Guion" icon={<MonitorPlay size={16}/>} aside={<span className={cn("text-[10px]", connected ? "text-positive" : "text-sage")}>{projected ? `Proyectada en ${projected.path}` : "Pestaña proyectada sin conectar"}</span>}>
            <ol className="grid gap-1.5">{presenterScript.map((step, index) => <li key={step.title}>
              <button onClick={() => goto(index)} className={cn("flex w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-left", index === current ? "border-[#c9dbb3] bg-tint" : "border-line hover:bg-tint/50")}>
                <span className={cn("grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-medium", index === current ? "bg-forest text-lime" : "bg-[#eef2e8] text-moss")}>{index + 1}</span>
                <span className="grid gap-0.5"><strong className="text-xs font-medium">{step.title}</strong><small className="text-[11px] text-sage">{step.note}</small></span>
              </button>
            </li>)}</ol>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button className={secondary} onClick={() => goto(Math.max((current ?? 0) - 1, 0))}><ArrowLeft size={14}/> Anterior</button>
              <button className={secondary} onClick={() => goto(Math.min((current ?? -1) + 1, presenterScript.length - 1))}>Siguiente <ArrowRight size={14}/></button>
              <button className={secondary} onClick={() => send({ type: "refresh" })}><RefreshCw size={14}/> Refrescar saldos</button>
            </div>
            <p className="mt-3 text-[10px] text-sage">En la pestaña proyectada: → y ← (o el clicker) avanzan y retroceden, R refresca y V veta la propuesta del agente.</p>
          </Card>

          <Card title="Agente" icon={<Bot size={16}/>}>
            <p className="mb-3 text-[11px] leading-relaxed text-sage">La pestaña proyectada ejecuta la orden con la sesión del tesorero: va a la vista del grupo y evalúa con una ventana de veto de 5 segundos.</p>
            <div className="flex flex-wrap gap-2">
              <button className={primary} onClick={() => send({ type: "agent", action: "evaluate", scenario: "surge", mode: "demo" })}>Evaluar con pico de ventas</button>
              <button className={secondary} onClick={() => send({ type: "agent", action: "evaluate", scenario: "normal", mode: "demo" })}>Evaluar con actividad normal</button>
              <button className={secondary} onClick={() => send({ type: "agent", action: "veto" })}>Vetar propuesta</button>
            </div>
          </Card>

          <Card title="Plan B" icon={<LifeBuoy size={16}/>}>
            <p className="mb-3 text-[11px] leading-relaxed text-sage">Si Fuji no responde, la pestaña proyectada pasa a la demo simulada con los últimos saldos que leyó este panel. El encabezado dice &quot;Demo simulada&quot;: no la muestres como si fuera on-chain.</p>
            <div className="flex flex-wrap gap-2">
              <button className={secondary} onClick={planB}><LifeBuoy size={14}/> Pasar a la demo simulada</button>
              <button className={secondary} onClick={() => send({ type: "goto", path: "/dashboard", step: 1 })}>Volver a Fuji</button>
            </div>
          </Card>
        </div>

        <div className="grid gap-5">
          <Card title="Antes de empezar" icon={<ShieldAlert size={16}/>} aside={status && <span className="text-[10px] text-sage">{status.checks.filter(item => item.ok).length} de {status.checks.length} en orden</span>}>
            {!status ? <p className="text-xs text-sage">{loading ? "Revisando…" : "Sin datos."}</p> : <ul className="grid gap-2">{status.checks.map(item => <li key={item.id} className="flex gap-2.5 text-xs">
              {item.ok ? <CircleCheck size={15} className="mt-0.5 shrink-0 text-positive"/> : <CircleX size={15} className="mt-0.5 shrink-0 text-danger"/>}
              <span className="grid gap-0.5"><strong className="font-medium">{item.label}</strong><small className="text-[11px] text-sage">{item.detail}</small></span>
            </li>)}</ul>}
          </Card>

          <Card title="Escenario" icon={<Wand2 size={16}/>} aside={status && <span className="text-[10px] text-sage">Wallet de demo {status.wallet.slice(0, 6)}…{status.wallet.slice(-4)}</span>}>
            {status && <>
              <table className="mb-3 w-full text-xs">
                <thead><tr className="text-left text-[10px] text-sage"><th className="pb-1.5 font-normal">Operativa</th><th className="pb-1.5 text-right font-normal">Saldo</th><th className="pb-1.5 text-right font-normal">Guion</th></tr></thead>
                <tbody>{status.accounts.map(account => {
                  const target = status.targets[String(account.id)];
                  return <tr key={account.id} className="border-t border-line">
                    <td className="py-1.5">{account.nombre}</td>
                    <td className="py-1.5 text-right tabular-nums">{formatArgt(account.saldo)} {token}</td>
                    <td className={cn("py-1.5 text-right tabular-nums", target && target !== account.saldo ? "text-warning" : "text-sage")}>{target ? `${formatArgt(target)} ${token}` : "—"}</td>
                  </tr>;
                })}</tbody>
              </table>
              {status.plan.length ? <ul className="mb-3 grid gap-1 text-[11px] text-ink">{status.plan.map((step, index) => <li key={index}>· {describeStep(step, names)}</li>)}</ul>
                : <p className="mb-3 text-[11px] text-positive">El vault ya está en posición.</p>}
              <button className={primary} onClick={() => void prepare()} disabled={preparing || !status.plan.length}>{preparing ? <><LoaderCircle size={14} className="spin"/> Firmando en Fuji…</> : <><Wand2 size={14}/> Preparar escenario</>}</button>
            </>}
            {prepared && <div className="mt-4 rounded-lg bg-tint p-3">
              <strong className="text-xs font-medium">{prepared.transactions.length ? `${prepared.transactions.length} transacciones confirmadas` : "No hizo falta mover nada"}</strong>
              <ul className="mt-2 grid gap-1 text-[11px]">{prepared.transactions.map(item => <li key={item.hash} className="flex flex-wrap items-center justify-between gap-2">
                <span>{describeStep(item.step, names)}</span><TxLink hash={item.hash} showHash/>
              </li>)}</ul>
            </div>}
            <p className="mt-3 flex items-center gap-1.5 text-[10px] text-sage"><ExternalLink size={11}/> Los saldos del guion se cambian con <code>PRESENTER_SCENARIO</code>, por ejemplo {"{\"0\":\"9.5\",\"1\":\"0.5\"}"}.</p>
          </Card>
        </div>
      </div>
    </div>
  </main>;
}
