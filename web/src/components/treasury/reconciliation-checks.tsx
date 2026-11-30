import { Check, Circle } from "lucide-react";
import { reconciliationChecks, type ReconciliationCheck } from "@/lib/intercompany-api";
import { cn } from "@/lib/utils";

/** The checks the server runs before marking a movement as reconciled, with the ones already passed. */
export function ReconciliationChecks({ passed, open = false }: { passed: readonly ReconciliationCheck[]; open?: boolean }) {
  return <details open={open} className="group">
    <summary className="cursor-pointer text-[11px] text-moss select-none">
      {passed.length} de {reconciliationChecks.length} chequeos de conciliación
    </summary>
    <ul className="mt-2 grid gap-1.5">{reconciliationChecks.map(check => {
      const ok = passed.includes(check.id);
      return <li key={check.id} className={cn("flex items-start gap-2 text-[11px] leading-relaxed", ok ? "text-ink" : "text-sage")}>
        {ok ? <Check size={13} className="mt-0.5 shrink-0 text-positive" aria-label="Verificado"/> : <Circle size={11} className="mt-1 shrink-0 text-[#b9c2ae]" aria-label="Pendiente"/>}
        {check.label}
      </li>;
    })}</ul>
  </details>;
}
