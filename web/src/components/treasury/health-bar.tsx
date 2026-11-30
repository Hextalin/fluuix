import type { Health } from "@/lib/treasury-view";
import { cn } from "@/lib/utils";

/** Balance against target, with a tick where the minimum is. */
export function HealthBar({ health, label }: { health: Health; label: string }) {
  if (health.state === "unset") return null;
  return <span className="relative block h-1.5 w-full overflow-visible rounded-full bg-[#e7ede0]" role="progressbar" aria-label={label} aria-valuenow={health.progress} aria-valuemin={0} aria-valuemax={100}>
    <span className={cn("block h-full rounded-full", health.state === "low" ? "bg-warning" : "bg-positive")} style={{ width: `${Math.max(health.progress, 2)}%` }}/>
    {health.minimumAt > 0 && <span aria-hidden className="absolute -top-1 h-3.5 w-0.5 rounded bg-ink/40" style={{ left: `${health.minimumAt}%` }} title="Mínimo"/>}
  </span>;
}

export function HealthLabel({ health }: { health: Health }) {
  const [text, tone] = health.state === "low" ? ["Bajo el mínimo", "text-warning"] : health.state === "ok" ? ["En rango", "text-positive"] : ["Sin umbrales", "text-sage"];
  return <span className={cn("inline-flex items-center gap-1.5 text-[10px] font-medium", tone)}><span aria-hidden className="size-1.5 rounded-full bg-current"/>{text}</span>;
}
