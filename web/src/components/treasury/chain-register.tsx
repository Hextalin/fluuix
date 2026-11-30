import type { ChainOperation } from "@/lib/intercompany-api";
import { formatRate, intercompanyLabels } from "@/lib/intercompany";
import { dateArgentina } from "@/lib/treasury-rail";
import { Money } from "./money";
import { StatusBadge } from "./status-badge";
import { TxLink } from "./tx-link";

/** Intercompany register stored by the API: what was prepared in Fluuix and its reconciliation state. */
export function ChainRegister({ operations, title = "Registro intercompany", description = "Movimientos preparados y conciliados con el vault de Fuji." }: { operations: ChainOperation[]; title?: string; description?: string }) {
  return <section className="payments-panel intercompany-panel">
    <div className="payments-heading"><div><h2>{title}</h2><p>{description}</p></div></div>
    <div className="table-scroll">{operations.length ? <table>
      <thead><tr><th>ORIGEN</th><th>DESTINO</th><th>TIPO</th><th>CAPITAL</th><th>INTERÉS</th><th>FECHA · ARGENTINA</th><th>ESTADO</th><th>SNOWTRACE</th></tr></thead>
      <tbody>{operations.map(operation => <tr key={operation.id}>
        <td>{operation.sourceName}</td><td>{operation.destinationName}</td>
        <td title={operation.note}>{intercompanyLabels[operation.terms.kind]}</td>
        <td className="amount-cell"><Money value={operation.amount} decimals={18}/></td>
        <td>{operation.terms.rateBps !== undefined ? formatRate(operation.terms.rateBps) : "—"}</td>
        <td>{dateArgentina(operation.confirmedAt ?? operation.createdAt)}</td>
        <td><StatusBadge kind="operation" status={operation.status}/></td>
        <td><TxLink hash={operation.txHash}/></td>
      </tr>)}</tbody>
    </table> : <div className="empty-state"><h3>El primer movimiento aparecerá acá.</h3></div>}</div>
  </section>;
}
