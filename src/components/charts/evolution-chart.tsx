"use client";

import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useHidden } from "@/components/privacy/privacy";
import { money, monthLabel } from "@/lib/format";
import { LegendRow, TooltipCard } from "./chart-tooltip";

export interface EvolutionPoint {
  month: string;
  invested: number;
  marketValue: number | null;
}

const MV = "var(--series-1)";
const INV = "var(--series-other)";

export function EvolutionChart({ rows, height = 260 }: { rows: EvolutionPoint[]; height?: number }) {
  const hidden = useHidden();
  const data = rows.map((r) => ({ ...r, label: monthLabel(r.month) }));
  return (
    <div className="space-y-3">
      <LegendRow
        items={[
          { label: "Valor de mercado dos ativos", color: MV },
          { label: "Valor investido", color: INV, dashed: true },
        ]}
      />
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="mvFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={MV} stopOpacity={0.22} />
                <stop offset="100%" stopColor={MV} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "var(--chart-axis)", strokeOpacity: 0.5 }} interval="preserveStartEnd" minTickGap={16} />
            <YAxis tickLine={false} axisLine={false} width={68} tickFormatter={(v) => (hidden ? "•••" : money(v, "BRL", { compact: true }))} domain={["auto", "auto"]} />
            <Tooltip
              cursor={{ stroke: "var(--chart-axis)", strokeDasharray: "3 3" }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const p = payload[0].payload as EvolutionPoint & { label: string };
                const items = [{ label: "Investido", value: p.invested, color: INV }];
                if (p.marketValue !== null) items.unshift({ label: "Valor de mercado", value: p.marketValue, color: MV });
                return <TooltipCard title={p.label} items={items} />;
              }}
            />
            <Area
              type="monotone"
              dataKey="marketValue"
              stroke={MV}
              strokeWidth={2}
              fill="url(#mvFill)"
              connectNulls
              dot={{ r: 3, strokeWidth: 2, stroke: "var(--chart-surface)", fill: MV }}
              activeDot={{ r: 5, strokeWidth: 2, stroke: "var(--chart-surface)" }}
              isAnimationActive={false}
            />
            <Line
              type="stepAfter"
              dataKey="invested"
              stroke={INV}
              strokeWidth={2}
              strokeDasharray="5 4"
              dot={false}
              activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--chart-surface)" }}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
