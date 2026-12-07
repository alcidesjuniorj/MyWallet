"use client";

import { useState } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { Sensitive } from "@/components/privacy/privacy";
import { money, percent } from "@/lib/format";
import { cn } from "@/lib/utils";
import { TooltipCard } from "./chart-tooltip";

export interface DonutSlice {
  key: string;
  label: string;
  value: number;
  weight: number;
  color: string;
  target?: number | null;
}

export function AllocationDonut({ data, centerLabel = "Total" }: { data: DonutSlice[]; centerLabel?: string }) {
  const [active, setActive] = useState<string | null>(null);
  const total = data.reduce((s, d) => s + d.value, 0);
  const focus = data.find((d) => d.key === active);

  return (
    <div className="flex flex-col items-center gap-5">
      <div className="relative h-44 w-44 shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="label"
              innerRadius="70%"
              outerRadius="100%"
              paddingAngle={data.length > 1 ? 1.5 : 0}
              cornerRadius={4}
              stroke="var(--chart-surface)"
              strokeWidth={2}
              isAnimationActive={false}
              onMouseEnter={(_, i) => setActive(data[i]?.key ?? null)}
              onMouseLeave={() => setActive(null)}
            >
              {data.map((d) => (
                <Cell key={d.key} fill={d.color} opacity={active && active !== d.key ? 0.35 : 1} />
              ))}
            </Pie>
            <Tooltip
              cursor={false}
              content={({ active: a, payload }) =>
                a && payload?.[0] ? (
                  <TooltipCard items={[{ label: String(payload[0].name), value: Number(payload[0].value), color: (payload[0].payload as DonutSlice).color }]} />
                ) : null
              }
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-[11px] text-muted-foreground">{focus ? focus.label : centerLabel}</span>
          <span className="num text-sm font-semibold">
            {focus ? percent(focus.weight, { digits: 1 }) : <Sensitive>{money(total, "BRL", { compact: true })}</Sensitive>}
          </span>
        </div>
      </div>

      <ul className="w-full min-w-0 flex-1 space-y-1" aria-label="Legenda">
        {data.map((d) => (
          <li
            key={d.key}
            onMouseEnter={() => setActive(d.key)}
            onMouseLeave={() => setActive(null)}
            className={cn("flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm transition-colors", active === d.key && "bg-muted")}
          >
            <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: d.color }} />
            <span className="min-w-0 flex-1 truncate">{d.label}</span>
            {d.target != null && (
              <span className="num hidden text-xs text-muted-foreground sm:inline" title="Meta">
                meta {percent(d.target, { digits: 0 })}
              </span>
            )}
            <span className="num w-14 text-right text-xs text-muted-foreground">{percent(d.weight, { digits: 1 })}</span>
            <span className="num w-24 text-right font-medium">
              <Sensitive>{money(d.value, "BRL", { compact: d.value >= 1e6 })}</Sensitive>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
