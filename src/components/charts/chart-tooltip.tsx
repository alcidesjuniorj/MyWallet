"use client";

import { Sensitive } from "@/components/privacy/privacy";
import { money } from "@/lib/format";

export interface TooltipItem {
  label: string;
  value: number;
  color: string;
}

export function TooltipCard({ title, items, total }: { title?: string; items: TooltipItem[]; total?: number }) {
  return (
    <div className="min-w-44 rounded-xl border bg-card/95 px-3 py-2 text-xs shadow-lg backdrop-blur">
      {title && <p className="mb-1.5 font-medium text-foreground">{title}</p>}
      <ul className="space-y-1">
        {items.map((it) => (
          <li key={it.label} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <span className="h-2 w-2 rounded-full" style={{ background: it.color }} />
              {it.label}
            </span>
            <span className="num font-medium text-foreground">
              <Sensitive>{money(it.value)}</Sensitive>
            </span>
          </li>
        ))}
      </ul>
      {total !== undefined && items.length > 1 && (
        <div className="mt-1.5 flex justify-between border-t pt-1.5 font-medium">
          <span className="text-muted-foreground">Total</span>
          <span className="num text-foreground">
            <Sensitive>{money(total)}</Sensitive>
          </span>
        </div>
      )}
    </div>
  );
}

export function LegendRow({ items }: { items: { label: string; color: string; dashed?: boolean }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          {i.dashed ? (
            <span className="h-0 w-3.5 border-t-2 border-dashed" style={{ borderColor: i.color }} />
          ) : (
            <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: i.color }} />
          )}
          {i.label}
        </li>
      ))}
    </ul>
  );
}
