import type { EffectiveIndicator, Indicator } from "@/lib/fundamentals";
import { percent } from "@/lib/format";
import { cn } from "@/lib/utils";

const shortDate = (d: Date) => d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });

export function formatIndicator(kind: Indicator, value: number) {
  return kind === "dy" ? percent(value) : value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Valor do indicador com a origem (auto/manual) e a data no título. */
export function IndicatorValue({ ind, kind, className }: { ind: EffectiveIndicator | null; kind: Indicator; className?: string }) {
  if (!ind) return <span className={cn("text-muted-foreground", className)}>—</span>;
  const origin = `${ind.source}${ind.at ? ` · ${shortDate(ind.at)}` : ""}`;
  return (
    <span className={cn("num", className)} title={origin}>
      {formatIndicator(kind, ind.value)}
      {ind.source === "manual" && <span className="ml-1 align-super text-[9px] font-medium text-primary">manual</span>}
    </span>
  );
}
