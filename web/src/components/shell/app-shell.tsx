"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { ArrowUpRight, Building2, ChevronDown, CircleHelp, Copy, LogOut, Menu, Network, ShieldCheck, Wallet, X } from "lucide-react";
import { shortAddress } from "@/lib/amount-format";
import { treasuryConfig } from "@/lib/config";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { onChainSectionNames, sectionFromPath, sections } from "./navigation";
import { ShellProvider, useShell } from "./shell-context";

const roleNames: Record<string, string> = { TESORERO: "Tesorero", ADMIN: "Administrador del vault" };

/** Stable color per address, so two wallets are easy to tell apart at a glance. */
function WalletAvatar({ address }: { address: string }) {
  const hue = Number.parseInt(address.slice(2, 8), 16) % 360;
  return <span aria-hidden className="size-5 shrink-0 rounded-full" style={{ background: `linear-gradient(135deg, hsl(${hue} 45% 72%), hsl(${(hue + 60) % 360} 40% 52%))` }}/>;
}

function NetworkChip({ live }: { live: boolean }) {
  return <span
    className="mock-badge whitespace-nowrap"
    title={live ? "Saldos y movimientos leídos del vault en Avalanche Fuji (red de pruebas)." : "Saldos y operaciones simulados en este navegador. No hay transacciones reales."}
  >
    <span style={live ? undefined : { background: "#b9c2ae" }}/>
    {live ? "Avalanche Fuji" : "Demo simulada"}
  </span>;
}

function WalletChip({ onChainPage }: { onChainPage: boolean }) {
  const { session, sessionStatus, disconnect } = useShell();
  const [copied, setCopied] = useState(false);
  if (sessionStatus === "loading") return <span className="h-7 w-28 animate-pulse rounded-full bg-[#e8eedf]" aria-label="Consultando sesión"/>;
  if (!session) {
    return onChainPage ? <span className="text-[10px] text-sage">Sin conectar</span> : <Link href="/dashboard" className="inline-flex items-center gap-1.5 rounded-full border border-[#d6dfca] px-2.5 py-1 text-[10px] text-ink hover:bg-tint">
      <Wallet size={13}/> Conectar wallet
    </Link>;
  }

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(session!.wallet);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch { /* The address is visible in the menu. */ }
  }

  return <DropdownMenu>
    <DropdownMenuTrigger className="inline-flex items-center gap-2 rounded-full border border-[#d6dfca] bg-surface py-1 pr-2 pl-1 text-[10px] text-ink outline-none hover:bg-tint focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-tint" aria-label={`Wallet conectada ${session.wallet}`}>
      <WalletAvatar address={session.wallet}/>
      <span className="hidden font-mono whitespace-nowrap sm:inline">{shortAddress(session.wallet)}</span>
      <ChevronDown size={12} className="text-moss"/>
    </DropdownMenuTrigger>
    <DropdownMenuContent>
      <DropdownMenuLabel>
        Wallet del tesorero
        <span className="mt-1 block font-mono text-[11px] break-all text-ink">{session.wallet}</span>
      </DropdownMenuLabel>
      <DropdownMenuItem onSelect={event => { event.preventDefault(); void copyAddress(); }}><Copy/> {copied ? "Dirección copiada" : "Copiar dirección"}</DropdownMenuItem>
      <DropdownMenuItem asChild><a href={`${treasuryConfig.explorerUrl}/address/${session.wallet}`} target="_blank" rel="noreferrer"><ArrowUpRight/> Ver en Snowtrace</a></DropdownMenuItem>
      <DropdownMenuSeparator/>
      <DropdownMenuLabel>Permisos en el vault</DropdownMenuLabel>
      {session.roles.map(role => <div key={role} className="flex items-center gap-2 px-2.5 py-1.5 text-xs"><ShieldCheck size={14} className="text-positive"/> {roleNames[role] ?? role}</div>)}
      <DropdownMenuSeparator/>
      <DropdownMenuItem onSelect={() => void disconnect()}><LogOut/> Cerrar sesión</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}

function ShellFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const section = sectionFromPath(pathname);
  const { chain, demo, live, groupName, badges, sectionHref } = useShell();
  const [menu, setMenu] = useState(false);
  const onChainPage = live && section.onChain;

  return <div className="demo-shell rail-shell">
    <aside className={`demo-sidebar rail-sidebar ${menu ? "mobile-expanded" : ""}`}>
      <Link href="/" className="brand" aria-label="Fluuix, inicio"><span className="brand-symbol"><i/><i/><i/></span>fluuix<span className="brand-dot">®</span></Link>
      <span className="rail-brand-caption">TREASURY RAIL</span>
      <button className="rail-menu" aria-label={menu ? "Cerrar navegación" : "Abrir navegación"} aria-expanded={menu} onClick={() => setMenu(!menu)}>{menu ? <X size={20}/> : <Menu size={20}/>}</button>
      <div className="workspace-switch">
        <span className="workspace-icon"><Building2 size={19}/></span>
        <div>{groupName}<small>{live ? `Avalanche Fuji · vault ${shortAddress(treasuryConfig.vaultAddress)}` : "Demo simulada"}</small></div>
      </div>
      <span className="sidebar-label">TESORERÍA DEL GRUPO</span>
      <nav aria-label="Secciones de Treasury Rail">{sections.map(item => <Link
        key={item.id}
        href={sectionHref(item.id)}
        aria-current={section.id === item.id ? "page" : undefined}
        className={section.id === item.id ? "active" : ""}
        onClick={() => setMenu(false)}
      >
        <item.icon size={18}/><span>{item.name}</span>
        {badges[item.id] !== undefined && <span className="nav-count">{badges[item.id]}</span>}
        {live && !item.onChain && <span className="ml-auto rounded border border-[#b7d19e33] px-1 text-[7px] tracking-wider text-[#8fa885] uppercase" title="Esta sección usa datos simulados">demo</span>}
      </Link>)}</nav>
      <div className="sidebar-bottom">
        <div className="demo-help"><Network size={19}/><strong>Muchas empresas. Una sola caja.</strong><p>Twin pone los pesos digitales.<br/>Vos ponés las reglas.</p><Link href="/#como-funciona">Conocé Treasury Rail <ArrowUpRight size={13}/></Link></div>
        <Link href="/" className="back-home">← Volver al inicio</Link>
      </div>
    </aside>
    <div className="demo-content">
      <header className="demo-header">
        <span>{groupName} <span>/</span> {section.name}</span>
        <div><NetworkChip live={onChainPage}/>{live && <WalletChip onChainPage={onChainPage}/>}{chain && demo && <Link href="/dashboard" className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[#d6dfca] px-2.5 py-1 text-[10px] text-ink hover:bg-tint" title="Operar el vault en Avalanche Fuji. Necesitás una wallet con el rol de tesorero."><Wallet size={13}/> Entrar con wallet</Link>}</div>
      </header>
      <main className="demo-main rail-main">
        {live && !section.onChain && <div className="demo-disclaimer" role="note"><CircleHelp size={15}/><span>Esta pantalla usa datos simulados. {onChainSectionNames.join(" y ")} están conectadas a Avalanche Fuji.</span></div>}
        {children}
      </main>
    </div>
  </div>;
}

export default function AppShell({ children }: { children: ReactNode }) {
  return <ShellProvider><ShellFrame>{children}</ShellFrame></ShellProvider>;
}
