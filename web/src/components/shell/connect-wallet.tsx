"use client";

import Link from "next/link";
import { ArrowUpRight, LoaderCircle, Wallet } from "lucide-react";
import { treasuryConfig } from "@/lib/config";
import { Address } from "@/components/treasury/address";
import { StepList, type StepState } from "@/components/treasury/step-list";
import { useShell, type ConnectStep } from "./shell-context";

const steps: { id: ConnectStep; title: string; detail: string }[] = [
  { id: "wallet", title: "Conectar la wallet", detail: "Core, MetaMask u otra compatible con Avalanche." },
  { id: "network", title: "Usar Avalanche Fuji", detail: "La red de pruebas donde está el vault." },
  { id: "signature", title: "Firmar el acceso", detail: "La firma abre la sesión. No mueve fondos ni cuesta gas." },
];
const order = steps.map(step => step.id);

/** Wallet connection inside the app shell: three visible steps and one message per failure. */
export function ConnectWallet() {
  const { connect, cancelConnect, connecting, connectError } = useShell();
  const busy = connecting !== null;
  const errorAt = connectError ? order.indexOf(connectError.step) : -1;
  const currentAt = connecting ? order.indexOf(connecting) : -1;
  const stateAt = (index: number): StepState => index === errorAt ? "error" : index === currentAt ? "current" : index < currentAt || index < errorAt ? "done" : "todo";

  return <section className="rail-form-panel max-w-2xl" aria-labelledby="connect-title">
    <div className="form-section-title"><span className="dialog-icon"><Wallet/></span><div>
      <h2 id="connect-title">Conectá la wallet del tesorero</h2>
      <p>Para ver los saldos del vault y registrar movimientos en Avalanche Fuji.</p>
    </div></div>

    <div className="mt-6"><StepList steps={steps.map((step, index) => ({ ...step, state: stateAt(index) }))}/></div>

    {connectError && <div className="form-error" role="alert">
      {connectError.kind === "no-wallet" ? <>
        <strong className="block font-medium">{connectError.message}</strong>
        Instalá <a className="underline" href="https://core.app" target="_blank" rel="noreferrer">Core</a> o <a className="underline" href="https://metamask.io/download/" target="_blank" rel="noreferrer">MetaMask</a> para firmar en Avalanche Fuji. Mientras tanto, podés recorrer todo en la <Link className="underline" href="/demo/dashboard">demo simulada</Link>, sin wallet.
      </> : connectError.kind === "no-role" && connectError.wallet ? <>
        <strong className="block font-medium">Esta wallet no tiene el rol TESORERO en el vault.</strong>
        <span className="mt-1 flex flex-wrap items-center gap-1">Wallet <Address address={connectError.wallet}/> · vault <Address address={treasuryConfig.vaultAddress}/></span>
        Pedile a quien administra el vault que le otorgue el rol, o elegí otra cuenta en la wallet y volvé a intentar.
      </> : connectError.message}
    </div>}

    <button className="button button-dark submit-button" disabled={busy} onClick={() => void connect()}>
      {busy ? <><LoaderCircle size={16} className="spin"/> Esperando la wallet…</> : connectError ? "Volver a intentar" : <>Conectar wallet <ArrowUpRight size={16}/></>}
    </button>
    {busy && <p className="mt-3 text-xs text-sage">
      ¿No se abrió la ventana? Abrí la extensión de la wallet: la solicitud puede estar esperando ahí. <button type="button" className="underline" onClick={cancelConnect}>Cancelar</button>
    </p>}
  </section>;
}
