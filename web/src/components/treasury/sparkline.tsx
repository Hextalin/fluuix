import { cn } from "@/lib/utils";

/** Small trend line for a series of balances (base units). Flat series draw a flat line. */
export function Sparkline({ values, className, label }: { values: bigint[]; className?: string; label: string }) {
  if (values.length < 2) return null;
  const width = 120;
  const height = 32;
  let min = values[0];
  let max = values[0];
  for (const value of values) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  const range = max - min;
  const points = values.map((value, index) => {
    const x = (index / (values.length - 1)) * width;
    const y = range === BigInt(0) ? height / 2 : height - 2 - Number((value - min) * BigInt(1000) / range) / 1000 * (height - 4);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  return <svg viewBox={`0 0 ${width} ${height}`} className={cn("h-8 w-[120px] overflow-visible", className)} role="img" aria-label={label}>
    <polyline points={points.join(" ")} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke"/>
  </svg>;
}
