import type { ReactNode } from "react";
import { Check, CircleAlert, LoaderCircle, Minus } from "lucide-react";
import { cn } from "@/lib/utils";

export type StepState = "todo" | "current" | "done" | "error" | "skipped";
export type Step = { id: string; title: string; detail?: ReactNode; state: StepState };

const marker: Record<StepState, string> = {
  done: "bg-positive text-white",
  error: "bg-danger text-white",
  current: "bg-forest text-lime",
  todo: "bg-[#eef2e8] text-moss",
  skipped: "bg-[#eef2e8] text-[#a3ae96]",
};

/** Vertical list of steps with their state. Used for the wallet connection and for transactions. */
export function StepList({ steps, compact = false }: { steps: Step[]; compact?: boolean }) {
  return <ol className={cn("grid", compact ? "gap-1.5" : "gap-2")}>{steps.map((step, index) => <li
    key={step.id}
    aria-current={step.state === "current" ? "step" : undefined}
    className={cn(
      "flex items-start gap-3 rounded-lg border px-3.5",
      compact ? "py-2" : "py-3",
      step.state === "error" ? "border-[#ebcfc4] bg-danger-soft/60" : step.state === "current" ? "border-[#c9dbb3] bg-tint" : "border-line",
      step.state === "skipped" && "opacity-60",
    )}
  >
    <span className={cn("mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-medium", marker[step.state])}>
      {step.state === "done" ? <Check size={13}/> : step.state === "current" ? <LoaderCircle size={13} className="spin"/> : step.state === "error" ? <CircleAlert size={13}/> : step.state === "skipped" ? <Minus size={13}/> : index + 1}
    </span>
    <span className="grid min-w-0 gap-0.5">
      <strong className="text-xs font-medium text-ink">{step.title}</strong>
      {step.detail && <span className="text-[11px] leading-relaxed break-words text-sage">{step.detail}</span>}
    </span>
  </li>)}</ol>;
}
