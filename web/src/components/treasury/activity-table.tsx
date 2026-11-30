"use client";

import { useState } from "react";
import { ArrowRight, Download, TriangleAlert } from "lucide-react";
import { formatRate } from "@/lib/intercompany";
import { treasuryConfig } from "@/lib/config";
import { dateArgentina, formatArgt } from "@/lib/treasury-rail";
import type { ActivityKind, ActivityRow } from "@/lib/treasury-view";
import { Money } from "./money";
import { StatusBadge } from "./status-badge";
import { TxLink } from "./tx-link";

const filters: { id: string; name: string; kinds: ActivityKind[] | null }[] = [
  { id: "all", name: "Todo", kinds: null },
  { id: "intercompany", name: "Intercompany", kinds: ["internal", "rebalance"] },
  { id: "payments", name: "Pagos", kinds: ["payment", "batch"] },
  { id: "cash", name: "Depósitos y retiros", kinds: ["deposit", "withdrawal"] },
  { id: "setup", name: "Configuración", kinds: ["setup", "other"] },
];
const pageSize = 25;

function download(rows: ActivityRow[]) {
  const escape = (value: string) => `"${value.replace(/^[=+@\-\t\r]/, "'$&").replaceAll('"', '""')}"`;
  const lines = [["Fecha Argentina", "Operación", "Desde", "Hacia", `Monto ${treasuryConfig.tokenSymbol}`, "Tasa", "Registro Fluuix", "Hash"],
    ...rows.map(row => [row.time ? dateArgentina(row.time) : "", row.label, row.from ?? "", row.to ?? "", row.amount ? formatArgt(row.amount, 18) : "",
      row.operation?.terms.rateBps !== undefined ? formatRate(row.operation.terms.rateBps) : "", row.operation ? `FLX:${row.operation.id}` : row.outside ? "Fuera de Fluuix" : "", row.txHash])];
  const url = URL.createObjectURL(new Blob(["﻿" + lines.map(line => line.map(escape).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8;" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "fluuix-actividad-vault.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Everything that happened in the vault, from the indexer, including movements made outside the app. */
export function ActivityTable({ rows, warning, title = "Actividad del vault" }: { rows: ActivityRow[]; warning?: string; title?: string }) {
  const [filter, setFilter] = useState("all");
  const kinds = filters.find(item => item.id === filter)?.kinds;
  const shown = kinds ? rows.filter(row => kinds.includes(row.kind)) : rows;
  return <section className="payments-panel rail-history">
    <div className="payments-heading">
      <div><h2>{title}</h2><p>Todo lo que registró el vault en Fuji, también lo que se hizo fuera de la app.</p></div>
      <button className="secondary-button" onClick={() => download(shown)} disabled={!shown.length}><Download size={14}/> Exportar CSV</button>
    </div>
    {warning && <p className="mx-6 mb-3 text-[11px] text-warning">{warning}</p>}
    <div className="payment-filters" aria-label="Filtrar actividad">{filters.map(item => <button key={item.id} className={filter === item.id ? "active" : ""} onClick={() => setFilter(item.id)}>{item.name}</button>)}</div>
    <div className="table-scroll">{shown.length ? <table>
      <thead><tr><th>OPERACIÓN</th><th>DESDE → HACIA</th><th>MONTO</th><th>FECHA · ARGENTINA</th><th>REGISTRO</th><th>SNOWTRACE</th></tr></thead>
      <tbody>{shown.slice(0, pageSize).map(row => <tr key={row.id}>
        <td><strong className="font-medium">{row.label}</strong>{row.operation?.terms.rateBps !== undefined && <small className="block text-sage">{formatRate(row.operation.terms.rateBps)}</small>}</td>
        <td>{row.from || row.to ? <span className="event-route">{row.from ?? "—"}<ArrowRight size={11}/>{row.to ?? "—"}</span> : "—"}</td>
        <td className="amount-cell">{row.amount ? <Money value={row.amount} decimals={18}/> : "—"}</td>
        <td className="event-date">{row.time ? dateArgentina(row.time) : "—"}</td>
        <td>{row.operation ? <StatusBadge kind="operation" status={row.operation.status}/>
          : row.outside ? <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-medium text-[#83592c]" title="Movimiento entre operativas que no pasó por el registro de Fluuix (por ejemplo, desde Remix o un script)."><TriangleAlert size={11}/> Fuera de Fluuix</span>
            : <span className="text-sage">—</span>}</td>
        <td><TxLink hash={row.txHash}/></td>
      </tr>)}</tbody>
    </table> : <div className="empty-state"><h3>No hay movimientos con este filtro.</h3></div>}</div>
    {shown.length > pageSize && <div className="history-note">Mostrando {pageSize} de {shown.length}. El CSV incluye todos los del filtro.</div>}
  </section>;
}
