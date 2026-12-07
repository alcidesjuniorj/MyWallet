"use client";

import { Fragment, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ChevronDown, Plus } from "lucide-react";
import type { AssetClass } from "@prisma/client";
import { Sensitive } from "@/components/privacy/privacy";
import { AssetAvatar, ClassBadge, Delta } from "@/components/ui/misc";
import { ASSET_CLASS_COLOR, ASSET_CLASS_LABEL } from "@/lib/constants";
import { money, percent, price, quantity } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { PositionRow } from "@/server/queries/portfolio-view";

export function PositionsTable({ rows, portfolioId }: { rows: PositionRow[]; portfolioId?: string }) {
  const [cls, setCls] = useState<AssetClass | "ALL">("ALL");
  const [broker, setBroker] = useState<string>("ALL");
  const [open, setOpen] = useState<string | null>(null);

  const classes = useMemo(() => [...new Set(rows.map((r) => r.assetClass))], [rows]);
  const brokers = useMemo(() => {
    const m = new Map<string, string>();
    rows.forEach((r) => r.brokers.forEach((b) => m.set(b.brokerAccountId, b.name)));
    return [...m.entries()];
  }, [rows]);

  const filtered = rows.filter(
    (r) => (cls === "ALL" || r.assetClass === cls) && (broker === "ALL" || r.brokers.some((b) => b.brokerAccountId === broker)),
  );
  const total = filtered.reduce((s, r) => s + r.marketValueBase, 0);

  const newOp = (assetId: string) =>
    `/operacoes/nova?asset=${assetId}${portfolioId ? `&portfolio=${portfolioId}` : ""}`;

  return (
    <div>
      {/* Filtros: uma linha acima da tabela */}
      <div className="flex flex-wrap items-center gap-2 px-4 pb-3 sm:px-5">
        <div className="-mx-1 flex max-w-full gap-1 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Classe de ativo">
          <Chip active={cls === "ALL"} onClick={() => setCls("ALL")}>
            Todos <span className="text-muted-foreground">{rows.length}</span>
          </Chip>
          {classes.map((c) => (
            <Chip key={c} active={cls === c} onClick={() => setCls(c)}>
              <span className="h-2 w-2 rounded-full" style={{ background: ASSET_CLASS_COLOR[c] }} />
              {ASSET_CLASS_LABEL[c]}
            </Chip>
          ))}
        </div>
        {brokers.length > 1 && (
          <select
            value={broker}
            onChange={(e) => setBroker(e.target.value)}
            className="ml-auto h-8 rounded-lg border border-input bg-card px-2 text-xs"
            aria-label="Filtrar por corretora"
          >
            <option value="ALL">Todas as corretoras</option>
            {brokers.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Desktop/tablet: tabela */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-y bg-muted/40 text-left text-xs text-muted-foreground">
              <th className="py-2.5 pr-3 pl-5 font-medium">Ativo</th>
              <th className="px-3 py-2.5 text-right font-medium">Qtd.</th>
              <th className="px-3 py-2.5 text-right font-medium">Preço médio</th>
              <th className="px-3 py-2.5 text-right font-medium">Cotação</th>
              <th className="px-3 py-2.5 text-right font-medium">Valor</th>
              <th className="hidden px-3 py-2.5 text-right font-medium xl:table-cell">Proventos</th>
              <th className="py-2.5 pr-5 pl-3 text-right font-medium lg:pr-3">Rentab.</th>
              <th className="hidden py-2.5 pr-5 pl-3 text-right font-medium lg:table-cell">% Cart.</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((r) => (
              <Fragment key={r.assetId}>
                <tr
                  className="group cursor-pointer border-b transition-colors hover:bg-muted/40"
                  onClick={() => setOpen(open === r.assetId ? null : r.assetId)}
                  aria-expanded={open === r.assetId}
                >
                  <td className="py-3 pr-3 pl-5">
                    <div className="flex items-center gap-3">
                      <AssetAvatar ticker={r.ticker} assetClass={r.assetClass} />
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5 font-semibold">
                          {r.ticker}
                          {r.warnings.length > 0 && <AlertTriangle className="h-3.5 w-3.5 text-warning" aria-label={r.warnings.join("; ")} />}
                          <ChevronDown className={cn("h-3.5 w-3.5 text-muted-foreground transition", open === r.assetId && "rotate-180")} />
                        </p>
                        <p className="max-w-[140px] truncate text-xs text-muted-foreground lg:max-w-[220px]">{r.name}</p>
                      </div>
                    </div>
                  </td>
                  <td className="num px-3 text-right">
                    <Sensitive>{quantity(r.quantity)}</Sensitive>
                  </td>
                  <td className="num px-3 text-right">
                    <Sensitive>{price(r.avgPrice, r.currency)}</Sensitive>
                  </td>
                  <td className="px-3 text-right">
                    <p className={cn("num", !r.hasQuote && "text-muted-foreground")} title={r.hasQuote ? undefined : "Sem cotação — usando preço médio"}>
                      {r.assetClass === "FIXED_INCOME" ? <Sensitive>{price(r.price, r.currency)}</Sensitive> : price(r.price, r.currency)}
                    </p>
                    {r.changePercent !== null && <Delta value={r.changePercent} className="text-[11px]" icon={false} />}
                  </td>
                  <td className="num px-3 text-right font-medium">
                    <Sensitive>{money(r.marketValueBase)}</Sensitive>
                  </td>
                  <td className="num hidden px-3 text-right text-muted-foreground xl:table-cell">
                    <Sensitive>{money(r.incomeBase)}</Sensitive>
                  </td>
                  <td className="pr-5 pl-3 text-right lg:pr-3">
                    <Delta value={r.returnPct} className="justify-end" />
                    <p className="text-[11px]">
                      <Delta value={r.unrealizedBase} kind="money" icon={false} />
                    </p>
                  </td>
                  <td className="hidden py-3 pr-5 pl-3 text-right lg:table-cell">
                    <div className="flex items-center justify-end gap-2">
                      <span className="num text-xs">{percent(r.weight, { digits: 1 })}</span>
                      <span className="hidden h-1.5 w-12 overflow-hidden rounded-full bg-muted lg:block">
                        <span className="block h-full rounded-full" style={{ width: `${Math.min(100, r.weight)}%`, background: ASSET_CLASS_COLOR[r.assetClass] }} />
                      </span>
                    </div>
                  </td>
                </tr>
                {open === r.assetId && (
                  <tr className="border-b bg-muted/30">
                    <td colSpan={8} className="px-5 py-3">
                      <BrokerBreakdown r={r} newOpHref={newOp(r.assetId)} />
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
          <tfoot>
            <tr className="text-sm font-semibold">
              <td className="py-3 pl-5" colSpan={4}>
                Total {cls !== "ALL" && `· ${ASSET_CLASS_LABEL[cls]}`}
              </td>
              <td className="num px-3 text-right">
                <Sensitive>{money(total)}</Sensitive>
              </td>
              <td colSpan={3} />
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Celular: cards empilhados */}
      <ul className="divide-y border-t md:hidden">
        {filtered.map((r) => (
          <li key={r.assetId}>
            <button className="flex w-full items-center gap-3 px-4 py-3 text-left" onClick={() => setOpen(open === r.assetId ? null : r.assetId)} aria-expanded={open === r.assetId}>
              <AssetAvatar ticker={r.ticker} assetClass={r.assetClass} size={40} />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1 font-semibold">
                  {r.ticker}
                  {r.warnings.length > 0 && <AlertTriangle className="h-3.5 w-3.5 text-warning" />}
                </p>
                <p className="num text-xs text-muted-foreground">
                  <Sensitive>
                    {quantity(r.quantity)} × {price(r.avgPrice, r.currency)}
                  </Sensitive>
                </p>
              </div>
              <div className="text-right">
                <p className="num font-semibold">
                  <Sensitive>{money(r.marketValueBase)}</Sensitive>
                </p>
                <Delta value={r.returnPct} className="text-xs" />
              </div>
            </button>
            {open === r.assetId && (
              <div className="space-y-3 bg-muted/30 px-4 py-3 text-sm">
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <Info
                    label="Cotação"
                    value={r.assetClass === "FIXED_INCOME" ? <Sensitive>{price(r.price, r.currency)}</Sensitive> : price(r.price, r.currency)}
                  />
                  <Info label="% Carteira" value={percent(r.weight, { digits: 1 })} />
                  <Info label="Custo" value={<Sensitive>{money(r.costBase)}</Sensitive>} />
                  <Info label="Proventos" value={<Sensitive>{money(r.incomeBase)}</Sensitive>} />
                </div>
                <ClassBadge assetClass={r.assetClass} />
                <BrokerBreakdown r={r} newOpHref={newOp(r.assetId)} />
              </div>
            )}
          </li>
        ))}
        <li className="flex justify-between px-4 py-3 text-sm font-semibold">
          <span>Total</span>
          <span className="num">
            <Sensitive>{money(total)}</Sensitive>
          </span>
        </li>
      </ul>
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors",
        active ? "border-primary/40 bg-primary-soft text-primary" : "border-transparent bg-muted text-foreground hover:bg-accent",
      )}
    >
      {children}
    </button>
  );
}

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-lg bg-card px-2.5 py-1.5">
      <p className="text-muted-foreground">{label}</p>
      <p className="num font-medium">{value}</p>
    </div>
  );
}

function BrokerBreakdown({ r, newOpHref }: { r: PositionRow; newOpHref: string }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-wrap gap-2">
        {r.brokers.map((b) => (
          <div key={b.brokerAccountId} className="rounded-lg border bg-card px-3 py-1.5 text-xs">
            <span className="font-medium">{b.name}</span>
            <span className="num ml-2 text-muted-foreground">
              <Sensitive>
                {quantity(b.quantity)} @ {price(b.avgPrice, r.currency)}
              </Sensitive>
            </span>
          </div>
        ))}
        {r.warnings.map((w) => (
          <p key={w} className="flex items-center gap-1 text-xs text-warning">
            <AlertTriangle className="h-3.5 w-3.5" /> {w}
          </p>
        ))}
      </div>
      <Link href={newOpHref} className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline" onClick={(e) => e.stopPropagation()}>
        <Plus className="h-3.5 w-3.5" /> Lançar operação
      </Link>
    </div>
  );
}
