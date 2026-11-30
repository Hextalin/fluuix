import type { OperationStatus } from "@/lib/intercompany-api";
import type { AutomationRun } from "@/lib/treasury-automation";
import { cn } from "@/lib/utils";

type Tone = "neutral" | "positive" | "warning" | "danger" | "chain";

const tones: Record<Tone, string> = {
  neutral: "bg-[#eef2e8] text-moss",
  positive: "bg-positive-soft text-[#4b6630]",
  warning: "bg-warning-soft text-[#83592c]",
  danger: "bg-danger-soft text-danger",
  chain: "bg-tint text-[#3f5f33]",
};

const operation: Record<OperationStatus, [string, Tone, string?]> = {
  pending: ["Por firmar", "warning", "Registrada en Fluuix, todavía sin hash de transacción."],
  submitted: ["Enviada", "chain", "La transacción está en Fuji y falta conciliarla."],
  confirmed: ["Confirmada", "positive"],
  reverted: ["Revertida", "danger"],
};

const run: Record<AutomationRun["status"], [string, Tone, string?]> = {
  scheduled: ["Programado", "warning", "Se ejecuta al vencer la ventana de veto."],
  vetoed: ["Vetado", "neutral"],
  skipped: ["Sin movimiento", "neutral"],
  submitted: ["Procesando en Fuji", "chain"],
  confirmed: ["Confirmado", "positive"],
  reverted: ["Revertido", "danger"],
};

type StatusBadgeProps =
  | { kind: "operation"; status: OperationStatus; className?: string }
  | { kind: "run"; status: AutomationRun["status"]; className?: string };

/** One label and color per state, the same everywhere. */
export function StatusBadge(props: StatusBadgeProps) {
  const [label, tone, hint] = props.kind === "operation" ? operation[props.status] : run[props.status];
  return <span title={hint} className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-medium leading-5", tones[tone], props.className)}>
    <span aria-hidden className="size-1.5 rounded-full bg-current opacity-70"/>
    {label}
  </span>;
}
