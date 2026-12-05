"use client";

import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Address } from "viem";
import { treasuryConfig } from "@/lib/config";
import { ensureFuji, getWallet, isUserRejection, WalletUnavailableError, walletErrorCode } from "@/lib/wallet-client";
import { isDemoPath, type SectionId } from "./navigation";

export type Session = { wallet: Address; roles: string[] };
export type SessionStatus = "loading" | "anonymous" | "connected";
export type ConnectStep = "wallet" | "network" | "signature";
export type ConnectError = {
  kind: "no-wallet" | "rejected" | "network" | "no-role" | "other";
  step: ConnectStep;
  message: string;
  wallet?: Address;
};

type ShellValue = {
  /** The app runs against the Fuji vault. */
  chain: boolean;
  /** The simulated demo under /demo: no wallet, even when the deploy runs against Fuji. */
  demo: boolean;
  /** `chain` and not in the demo: the page may read the vault and use the wallet. */
  live: boolean;
  /** Link to a section that keeps the visitor inside the demo when they are in it. */
  sectionHref: (id: SectionId) => string;
  groupName: string;
  session: Session | null;
  sessionStatus: SessionStatus;
  /** Step in progress while connecting, or null. */
  connecting: ConnectStep | null;
  connectError: ConnectError | null;
  connect: () => Promise<void>;
  /** Stops waiting for the wallet (a request it never answered) so the visitor can try again. */
  cancelConnect: () => void;
  disconnect: () => Promise<void>;
  /** Call when an API answers 401: the session cookie expired. */
  signedOut: () => void;
  badges: Partial<Record<SectionId, number>>;
  setBadge: (id: SectionId, value?: number) => void;
};

const ShellContext = createContext<ShellValue | null>(null);

export function useShell() {
  const value = useContext(ShellContext);
  if (!value) throw new Error("useShell must be used inside <ShellProvider>.");
  return value;
}

class SessionRequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

async function sessionRequest<T>(body?: object): Promise<T> {
  const response = await fetch("/api/intercompany/session", {
    cache: "no-store",
    ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new SessionRequestError(response.status, data.error ?? "No se pudo abrir la sesión.");
  return data as T;
}

function describe(error: unknown, step: ConnectStep, wallet?: Address): ConnectError {
  if (error instanceof WalletUnavailableError) return { kind: "no-wallet", step, message: error.message };
  if (isUserRejection(error)) return { kind: "rejected", step, message: "Cancelaste la solicitud en la wallet. Podés volver a intentarlo cuando quieras." };
  if (error instanceof SessionRequestError && error.status === 403) return { kind: "no-role", step, wallet, message: error.message };
  const code = walletErrorCode(error);
  if (code === -32002) return { kind: "other", step, message: "La wallet ya tiene una solicitud abierta. Abrí la extensión, aceptala o rechazala, y volvé a intentar." };
  if (code === 4100) return { kind: "other", step, wallet, message: "La wallet no tiene autorizada esta cuenta para este sitio. Volvé a intentar: te va a pedir que elijas la cuenta del tesorero." };
  if (step === "network") return { kind: "network", step, message: "No pudimos cambiar la wallet a Avalanche Fuji. Elegí la red Fuji (chain ID 43113) en la wallet y volvé a intentar." };
  return { kind: "other", step, wallet, message: error instanceof Error ? error.message : "No se pudo conectar la wallet." };
}

export function ShellProvider({ children }: { children: ReactNode }) {
  const chain = treasuryConfig.mode === "chain";
  const [session, setSession] = useState<Session | null>(null);
  const [sessionStatus, setSessionStatus] = useState<SessionStatus>(chain ? "loading" : "anonymous");
  const [connecting, setConnecting] = useState<ConnectStep | null>(null);
  const [connectError, setConnectError] = useState<ConnectError | null>(null);
  const [badges, setBadges] = useState<Partial<Record<SectionId, number>>>({});

  useEffect(() => {
    if (!chain) return;
    let active = true;
    sessionRequest<Session>().then(data => {
      if (!active) return;
      setSession(data);
      setSessionStatus("connected");
    }).catch(() => {
      if (active) setSessionStatus("anonymous");
    });
    return () => { active = false; };
  }, [chain]);

  // Each attempt has an id: a cancelled attempt that the wallet answers late changes nothing.
  const attempt = useRef(0);
  // After an unauthorized account or one without the role, the next attempt opens the wallet's account picker.
  const pickAccount = useRef(false);

  const connect = useCallback(async () => {
    const id = ++attempt.current;
    const stale = () => attempt.current !== id;
    let step: ConnectStep = "wallet";
    let wallet: Address | undefined;
    setConnectError(null);
    try {
      setConnecting(step);
      const client = getWallet();
      if (pickAccount.current) {
        // EIP-2255. Wallets without it fall through to eth_requestAccounts.
        await client.requestPermissions({ eth_accounts: {} }).catch((error: unknown) => {
          if (isUserRejection(error)) throw error;
        });
        if (stale()) return;
      }
      [wallet] = await client.requestAddresses();
      if (stale()) return;
      if (!wallet) throw new Error("Seleccioná una cuenta en tu wallet.");
      step = "network";
      setConnecting(step);
      await ensureFuji(client);
      if (stale()) return;
      step = "signature";
      setConnecting(step);
      const { message } = await sessionRequest<{ message: string }>({ wallet });
      if (stale()) return;
      const signature = await client.signMessage({ account: wallet, message });
      if (stale()) return;
      await sessionRequest({ wallet, signature });
      const opened = await sessionRequest<Session>();
      if (stale()) return;
      pickAccount.current = false;
      setSession(opened);
      setSessionStatus("connected");
    } catch (error) {
      if (stale()) return;
      const detail = describe(error, step, wallet);
      if (detail.kind === "no-role" || walletErrorCode(error) === 4100) pickAccount.current = true;
      setConnectError(detail);
    } finally {
      if (!stale()) setConnecting(null);
    }
  }, []);

  const cancelConnect = useCallback(() => {
    attempt.current++;
    setConnecting(null);
  }, []);

  const disconnect = useCallback(async () => {
    try { await sessionRequest({ disconnect: true }); } catch { /* The cookie expires on its own. */ }
    setSession(null);
    setSessionStatus("anonymous");
  }, []);

  const signedOut = useCallback(() => {
    setSession(null);
    setSessionStatus("anonymous");
  }, []);

  const setBadge = useCallback((id: SectionId, value?: number) => {
    setBadges(current => current[id] === value ? current : { ...current, [id]: value });
  }, []);

  const demo = isDemoPath(usePathname());
  const sectionHref = useCallback((id: SectionId) => demo ? `/demo/${id}` : `/${id}`, [demo]);

  const value = useMemo<ShellValue>(() => ({
    chain, demo, live: chain && !demo, sectionHref, groupName: treasuryConfig.groupName, session, sessionStatus, connecting, connectError,
    connect, cancelConnect, disconnect, signedOut, badges, setBadge,
  }), [chain, demo, sectionHref, session, sessionStatus, connecting, connectError, connect, cancelConnect, disconnect, signedOut, badges, setBadge]);

  return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>;
}
