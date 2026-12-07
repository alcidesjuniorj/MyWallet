"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { INCOME_SERIES, TX_LABEL } from "@/lib/constants";
import { useHidden } from "@/components/privacy/privacy";
import { money, monthLabel } from "@/lib/format";
import type { IncomeRow } from "@/lib/finance/income";
import { LegendRow, TooltipCard } from "./chart-tooltip";

export function IncomeBars({ rows, height = 240 }: { rows: IncomeRow[]; height?: number }) {
  const hidden = useHidden();
  const present = INCOME_SERIES.filter((s) => rows.some((r) => (r[s.type] ?? 0) > 0));
  const series = present.length ? present : INCOME_SERIES.slice(0, 1);
  const data = rows.map((r) => ({ ...r, label: monthLabel(r.month) }));

  return (
    <div className="space-y-3">
      {series.length > 1 && <LegendRow items={series.map((s) => ({ label: TX_LABEL[s.type], color: s.color }))} />}
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }} barCategoryGap="22%">
            <CartesianGrid vertical={false} strokeWidth={1} />
            <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "var(--chart-axis)", strokeOpacity: 0.5 }} interval="preserveStartEnd" minTickGap={8} />
            <YAxis
              tickLine={false}
              axisLine={false}
              width={68}
              tickFormatter={(v) => (hidden ? "•••" : money(v, "BRL", { compact: true }))}
            />
            <Tooltip
              cursor={{ fill: "var(--muted)", opacity: 0.6 }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const row = payload[0].payload as IncomeRow & { label: string };
                return (
                  <TooltipCard
                    title={row.label}
                    total={row.total}
                    items={series.map((s) => ({ label: TX_LABEL[s.type], value: row[s.type] ?? 0, color: s.color }))}
                  />
                );
              }}
            />
            {series.map((s, i) => (
              <Bar
                key={s.type}
                dataKey={s.type}
                stackId="income"
                fill={s.color}
                stroke="var(--chart-surface)"
                strokeWidth={1}
                radius={i === series.length - 1 ? [4, 4, 0, 0] : 0}
                maxBarSize={28}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
