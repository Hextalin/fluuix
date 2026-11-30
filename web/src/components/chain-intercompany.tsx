"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowDownUp, CircleHelp, RefreshCw } from "lucide-react";
import type { Hash } from "viem";
import { avalancheFuji } from "viem/chains";
import { operationReference, transactionHashPattern, type ChainOperation, type ChainSnapshot, type ConfirmationResult } from "@/lib/intercompany-api";
import { api, RequestError, saveSettlement } from "@/lib/intercompany-client";
import { intercompanyLabels, parseRateBps, type IntercompanyTerms } from "@/lib/intercompany";
import { treasuryConfig } from "@/lib/config";
import { formatArgt, parseArgt } from "@/lib/treasury-rail";
import { vaultAbi } from "@/lib/vault-abi";
import { ensureFuji, getReader, getWallet, isUserRejection } from "@/lib/wallet-client";
import { PALERMO_ID } from "@/lib/treasury-automation";
import { Address } from "./treasury/address";
import { AmountInput } from "./treasury/amount-input";
import { ChainRegister } from "./treasury/chain-register";
import { TxExplainer, TxProgress, type TxPhase, type TxState } from "./treasury/tx-progress";
import { ConnectWallet } from "./shell/connect-wallet";
import { useShell } from "./shell/shell-context";
import { GroupOverview } from "./group-overview";
import TreasuryAutomationPanel from "./treasury-automation-panel";

const token = treasuryConfig.tokenSymbol;

function storedHash(vault: string, id: string, hash?: Hash | null) {
  const key = `fluuix-fuji:${vault}:${id}`;
  try {
    if (hash === null) sessionStorage.removeItem(key);
    else if (hash) sessionStorage.setItem(key, hash);
    return sessionStorage.getItem(key) ?? "";
  } catch { return ""; }
}

/**
 * Ask the server to reconcile a hash, retrying while Fuji has not indexed it yet. `settlementMs` is the
 * confirmation time measured here, stored for the group's median (migration 005).
 */
async function reconcile(vault: string, id: string, hash: Hash, attempts: number, delay = 1800, settlementMs?: number) {
  let result: ConfirmationResult | null = null;
  for (let attempt = 0; attempt < attempts; attempt++) {
    result = await api<ConfirmationResult>(`/${id}/confirmacion`, settlementMs === undefined ? { hash } : { hash, settlementMs });
    if (!result.pending) {
      storedHash(vault, id, null);
      return result;
    }
    if (attempt + 1 < attempts) await new Promise(resolve => setTimeout(resolve, delay));
  }
  return result;
}

export function Loading({ view }: { view: "dashboard" | "mover" }) {
  return <div role="status" aria-label="Leyendo el vault en Fuji">
    {view === "dashboard" ? <div className="operations-grid rail-chain-operations">{[0, 1, 2].map(index => <div key={index} className="h-[132px] animate-pulse rounded-xl bg-[#e9efe1]"/>)}</div>
      : <div className="h-80 max-w-[700px] animate-pulse rounded-xl bg-[#e9efe1]"/>}
  </div>;
}

export default function ChainIntercompany({ view, automation = false }: { view: "dashboard" | "mover"; automation?: boolean }) {
  const { session, sessionStatus } = useShell();
  return <>
    <div className="dashboard-heading"><div><span className="eyebrow">FLUUIX / TREASURY RAIL</span>
      <h1>{view === "mover" ? "Movimiento intercompany" : "Tesorería del grupo"}</h1>
      <p>{view === "mover" ? "Prepará las condiciones y firmá la transferencia desde tu wallet." : "Saldos del vault y registro conciliado en Avalanche Fuji."}</p></div>
    </div>
    {sessionStatus === "loading" ? <Loading view={view}/>
      : session ? <ConnectedTreasury key={session.wallet} view={view} automation={automation}/>
        : <ConnectWallet/>}
  </>;
}

function ConnectedTreasury({ view, automation }: { view: "dashboard" | "mover"; automation: boolean }) {
  const { signedOut } = useShell();
  const [snapshot, setSnapshot] = useState<ChainSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [tx, setTx] = useState<TxState | null>(null);
  const [kind, setKind] = useState<IntercompanyTerms["kind"]>("loan");
  const [sourceId, setSourceId] = useState("");
  const [destinationId, setDestinationId] = useState("");
  const [recoveryId, setRecoveryId] = useState("");
  const [recoveryHash, setRecoveryHash] = useState("");
  const [version, setVersion] = useState(0);
  const lock = useRef(false);

  const fail = useCallback((error: unknown, fallback: string) => {
    if (error instanceof RequestError && error.status === 401) signedOut();
    setError(error instanceof Error ? error.message : fallback);
  }, [signedOut]);

  const refreshSnapshot = useCallback(async () => {
    try {
      setSnapshot(await api<ChainSnapshot>());
    } catch (error) {
      fail(error, "No se pudieron actualizar los saldos.");
    }
  }, [fail]);

  // Presenter mode (UI-06): the projected tab refreshes balances and history on request (or with R).
  useEffect(() => {
    const onRefresh = () => {
      setVersion(current => current + 1);
      void refreshSnapshot();
    };
    window.addEventListener("fluuix:refresh", onRefresh);
    return () => window.removeEventListener("fluuix:refresh", onRefresh);
  }, [refreshSnapshot]);

  useEffect(() => {
    let active = true;
    /** Operations sent from a tab that closed before reconciling: retry them once, quietly. */
    async function resume(current: ChainSnapshot) {
      const open = current.operations
        .filter(op => op.status === "pending" || op.status === "submitted")
        .map(op => ({ op, hash: op.txHash || storedHash(current.vault, op.id) }))
        .filter(({ hash }) => transactionHashPattern.test(hash));
      if (!open.length) return;
      setMessage(`Retomando ${open.length === 1 ? "1 operación que había" : `${open.length} operaciones que habían`} quedado sin conciliar…`);
      let settled = 0;
      for (const { op, hash } of open) {
        const result = await reconcile(current.vault, op.id, hash as Hash, 1).catch(() => null);
        if (result && !result.pending) settled++;
      }
      if (!active) return;
      setSnapshot(await api<ChainSnapshot>());
      setMessage(settled === open.length
        ? `Se ${settled === 1 ? "concilió 1 operación pendiente" : `conciliaron ${settled} operaciones pendientes`}.`
        : "Hay transacciones que Fuji todavía no confirmó. Se vuelven a verificar la próxima vez que abras la app.");
    }
    api<ChainSnapshot>().then(data => {
      if (!active) return;
      setSnapshot(data);
      setLoading(false);
      void resume(data).catch(() => { if (active) setMessage(""); });
    }).catch(error => {
      if (!active) return;
      fail(error, "No se pudo leer el vault en Fuji.");
      setLoading(false);
    });
    return () => { active = false; };
  }, [fail]);

  async function run(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await action();
    } catch (error) {
      fail(error, "No se pudo completar la operación.");
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!snapshot || lock.current) return;
    const current = snapshot;
    const fields = new FormData(event.currentTarget);
    const source = current.operativas.find(op => String(op.id) === sourceId);
    const destination = current.operativas.find(op => String(op.id) === destinationId);
    const amount = String(fields.get("amount"));
    const rate = String(fields.get("rate") ?? "");
    const summary = `${intercompanyLabels[kind]} · ${source?.nombre ?? "?"} → ${destination?.nombre ?? "?"} · ${amount} ${token}${kind === "loan" && rate ? ` · ${rate}% TNA` : ""}`;
    let phase: TxPhase = "prepare";
    const update = (patch: Partial<TxState>) => setTx(previous => previous && { ...previous, ...patch });
    setTx({ summary, phase, checks: [] });

    void run(async () => {
      try {
        const walletClient = getWallet();
        const [account] = await walletClient.getAddresses();
        if (account?.toLowerCase() !== current.wallet.toLowerCase()) throw new Error("Seleccioná en la wallet la cuenta con la que iniciaste sesión.");
        await ensureFuji(walletClient);
        parseArgt(amount);
        const terms: IntercompanyTerms = kind === "loan" ? { kind, rateBps: parseRateBps(rate) } : { kind };
        const { operation } = await api<{ operation: ChainOperation }>("", {
          id: crypto.randomUUID(), sourceId: Number(sourceId), destinationId: Number(destinationId),
          amount, terms, note: fields.get("note"),
        });
        setSnapshot(previous => previous && { ...previous, operations: [operation, ...previous.operations] });
        setRecoveryId(operation.id);
        setRecoveryHash("");

        phase = "sign";
        update({ phase, reference: operationReference(operation.id) });
        const reader = getReader();
        const request = {
          account, address: current.vault, abi: vaultAbi, functionName: "transferirInterno",
          args: [BigInt(operation.sourceId), BigInt(operation.destinationId), BigInt(operation.amount), operationReference(operation.id)],
        } as const;
        try {
          const [gas, gasPrice] = await Promise.all([reader.estimateContractGas(request), reader.getGasPrice()]);
          update({ estimatedFee: gas * gasPrice });
        } catch { /* The wallet shows its own estimate. */ }
        const hash = await walletClient.writeContract({ ...request, chain: avalancheFuji });
        const sentAt = performance.now();
        storedHash(current.vault, operation.id, hash);
        setRecoveryHash(hash);

        phase = "confirm";
        update({ phase, hash });
        let measured: number | undefined;
        try {
          const receipt = await reader.waitForTransactionReceipt({ hash, pollingInterval: 250, timeout: 90_000 });
          const seconds = (performance.now() - sentAt) / 1000;
          update({ confirmation: {
            block: receipt.blockNumber, seconds, fee: receipt.gasUsed * receipt.effectiveGasPrice, reverted: receipt.status === "reverted",
          } });
          if (receipt.status === "success") {
            saveSettlement(current.vault, { hash, seconds });
            measured = Math.round(seconds * 1000);
          }
        } catch { /* The server still checks the receipt below. */ }

        phase = "reconcile";
        update({ phase });
        const result = await reconcile(current.vault, operation.id, hash, 6, 1200, measured);
        if (result) update({ checks: result.checks });
        if (result && !result.pending) {
          const settled = result.operation.status === "confirmed" ? "confirmed" : "reverted";
          update({ phase: "done", settled });
        }
        setSnapshot(await api<ChainSnapshot>());
      } catch (error) {
        const message = isUserRejection(error)
          ? "Rechazaste la firma en la wallet. El movimiento quedó registrado sin enviar; podés prepararlo de nuevo."
          : error instanceof Error ? error.message : "No se pudo completar el movimiento.";
        update({ error: { phase, message } });
        if (error instanceof RequestError && error.status === 401) signedOut();
      }
    });
  }

  function recover(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!snapshot) return;
    const current = snapshot;
    void run(async () => {
      const hash = recoveryHash.trim();
      if (!recoveryId || !transactionHashPattern.test(hash)) throw new Error("Elegí una operación e ingresá su hash de Fuji.");
      const result = await reconcile(current.vault, recoveryId, hash as Hash, 2);
      if (result && !result.pending) {
        setRecoveryId("");
        setRecoveryHash("");
        setMessage(result.operation.status === "confirmed" ? "Movimiento conciliado con Avalanche Fuji." : "La transacción fue revertida en Fuji.");
      } else {
        setMessage("Fuji todavía está procesando el hash. Volvé a verificarlo en unos segundos.");
      }
      setSnapshot(await api<ChainSnapshot>());
    });
  }

  if (loading) return <Loading view={view}/>;
  if (!snapshot) return <div className="rail-form-panel max-w-[700px]">
    <p className="form-error" role="alert">{error || "No se pudo leer el vault en Fuji."}</p>
    <button className="secondary-button mt-4" onClick={() => { setLoading(true); setError(""); void refreshSnapshot().finally(() => setLoading(false)); }}><RefreshCw size={14}/> Volver a intentar</button>
  </div>;

  const open = snapshot.operations.filter(op => op.status === "pending" || op.status === "submitted");
  const source = snapshot.operativas.find(op => String(op.id) === sourceId);
  const inFlight = Boolean(tx && tx.phase !== "done" && !tx.error);
  return <>
    {error && <p className="form-error" role="alert">{error}</p>}
    {message && <p className="rail-chain-message" role="status">{message}</p>}
    {view === "mover" && <div className="grid items-start gap-x-6 xl:grid-cols-[minmax(0,700px)_minmax(300px,420px)]">
      <form className="rail-form-panel rail-chain-transfer" onSubmit={submit}>
        <div className="form-section-title"><span className="dialog-icon"><ArrowDownUp/></span><div><h2>Preparar transferencia</h2><p className="flex flex-wrap items-center gap-1">Vault <Address address={snapshot.vault}/></p></div></div>
        <div className="form-columns">
          <label>Desde<select name="source" value={sourceId} onChange={event => { setSourceId(event.target.value); if (event.target.value === destinationId) setDestinationId(""); }} required>
            <option value="" disabled>Elegí origen</option>
            {snapshot.operativas.map(op => <option key={op.id} value={op.id}>{op.nombre} · {formatArgt(op.saldo)} {token}</option>)}
          </select></label>
          <label>Hacia<select name="destination" value={destinationId} onChange={event => setDestinationId(event.target.value)} required>
            <option value="" disabled>Elegí destino</option>
            {snapshot.operativas.filter(op => String(op.id) !== sourceId).map(op => <option key={op.id} value={op.id}>{op.nombre}</option>)}
          </select></label>
        </div>
        <div className="form-columns">
          <label>Capital en {token}<AmountInput name="amount" maxLength={60} required placeholder="500.000" available={source?.saldo}/></label>
          <label>Concepto intercompany<select value={kind} onChange={event => setKind(event.target.value as IntercompanyTerms["kind"])}>{Object.entries(intercompanyLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        </div>
        {kind === "loan" && <label>Tasa pactada (% TNA)<input name="rate" required inputMode="decimal" maxLength={6} placeholder="12,5"/><small>El registro guarda la tasa como dato contable.</small></label>}
        <label>{kind === "other" ? "Detalle del movimiento" : "Nota contable (opcional)"}<input name="note" maxLength={120} required={kind === "other"}/></label>
        <button className="button button-dark submit-button" disabled={busy || inFlight || snapshot.operativas.length < 2}>{inFlight ? "Movimiento en curso…" : "Preparar y firmar en Fuji"}</button>
      </form>
      <aside className="my-6 xl:sticky xl:top-6">{tx ? <TxProgress tx={tx} onClose={() => setTx(null)}/> : <TxExplainer/>}</aside>
    </div>}
    {view === "dashboard" && <GroupOverview snapshot={snapshot} version={version} automationPanel={automation
      ? <TreasuryAutomationPanel balance={snapshot.operativas.find(op => op.id === PALERMO_ID)?.saldo} onSettled={refreshSnapshot}/> : undefined}/>}
    {view === "mover" && <ChainRegister operations={snapshot.operations}/>}
    {!!open.length && <details className="rail-form-panel rail-chain-recovery">
      <summary className="flex cursor-pointer items-center gap-3 text-xs text-ink"><span className="dialog-icon"><CircleHelp/></span>¿Una transacción quedó sin conciliar? Verificala con su hash.</summary>
      <form onSubmit={recover}>
        <label>Operación<select required value={recoveryId} onChange={event => {
          const id = event.target.value;
          const operation = open.find(op => op.id === id);
          setRecoveryId(id);
          setRecoveryHash(operation?.txHash || storedHash(snapshot.vault, id));
        }}><option value="">Elegí una operación</option>{open.map(op => <option key={op.id} value={op.id}>{op.sourceName} → {op.destinationName} · {formatArgt(op.amount)} {token} · {op.id.slice(0, 8)}</option>)}</select></label>
        <label>Hash de la transacción<input value={recoveryHash} onChange={event => setRecoveryHash(event.target.value)} placeholder="0x…" maxLength={66} required spellCheck={false}/></label>
        <button className="button button-dark submit-button" disabled={busy}>Verificar en Fuji</button>
      </form>
    </details>}
  </>;
}
