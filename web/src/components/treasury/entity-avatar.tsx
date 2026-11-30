import { cn } from "@/lib/utils";

const palette = ["#dfeccd", "#e6e1f3", "#f3e4d3", "#d6ebe8", "#efe0e6", "#e3e9d2", "#dde6f2"];

/** Company initials with a stable color per id ("Caja central" → CC, "Palermo" → PA). */
export function EntityAvatar({ id, name, className }: { id: number; name: string; className?: string }) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const initials = (words.length > 1 ? words[0][0] + words[1][0] : name.slice(0, 2)).toUpperCase();
  return <span aria-hidden className={cn("grid size-9 shrink-0 place-items-center rounded-lg text-[11px] font-semibold text-ink", className)} style={{ background: palette[id % palette.length] }}>
    {initials}
  </span>;
}
