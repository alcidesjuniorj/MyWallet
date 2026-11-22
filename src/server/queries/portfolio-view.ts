import "server-only";
import type { Asset, AssetClass, PriceQuote, RateIndex, Transaction } from "@prisma/client";
import { prisma } from "@/lib/db";
import { computeCashBalances } from "@/lib/finance/cash";
import { D } from "@/lib/finance/decimal";
import { fixedIncomeFactor, type IndexPoint } from "@/lib/finance/fixedIncome";
import { incomeByMonth, incomeTotal, monthKey, type IncomeRow } from "@/lib/finance/income";
import { computePosition, computePositionsByBroker } from "@/lib/finance/position";
import type { FinTx } from "@/lib/finance/types";
import { valuePosition } from "@/lib/finance/valuation";

type TxFull = Transaction & {
  asset: (Asset & { quote: PriceQuote | null }) | null;
  brokerAccount: { id: string; nickname: string | null; broker: { name: string } };
};

export interface PositionRow {
  assetId: string;
  ticker: string;
  name: string;
  assetClass: AssetClass;
  currency: "BRL" | "USD";
  quantity: number;
  avgPrice: number;
  price: number;
  hasQuote: boolean;
  quoteAt: string | null;
  changePercent: number | null;
  costBase: number;
  marketValueBase: number;
  unrealizedBase: number;
  returnPct: number;
  incomeBase: number;
  realizedBase: number;
  weight: number;
  brokers: { brokerAccountId: string; name: string; quantity: number; avgPrice: number }[];
  warnings: string[];
}

export interface CashRow {
  brokerAccountId: string;
  name: string;
  currency: "BRL" | "USD";
  balance: number;
  balanceBase: number;
}

export interface SliceRow {
  key: string;
  label: string;
  value: number;
  weight: number;
}

export interface EvolutionRow {
  month: string;
  invested: number;
  marketValue: number | null;
}

export interface PortfolioView {
  totals: {
    invested: number;
    marketValue: number;
    unrealized: number;
    unrealizedPct: number;
    realized: number;
    income: number;
    income12m: number;
    cash: number;
    equity: number;
    dayChange: number;
    dayChangePct: number;
    totalReturn: number;
  };
  positions: PositionRow[];
  closedPositions: PositionRow[];
  cash: CashRow[];
  byClass: SliceRow[];
  byBroker: SliceRow[];
  incomeMonthly: IncomeRow[];
  evolution: EvolutionRow[];
  fx: number;
  lastQuoteAt: string | null;
  txCount: number;
}

const brokerName = (b: TxFull["brokerAccount"]) => b.nickname || b.broker.name;

export function toFin(t: Transaction): FinTx {
  return {
    id: t.id,
    date: t.date,
    type: t.type,
    brokerAccountId: t.brokerAccountId,
    assetId: t.assetId,
    currency: t.currency,
    quantity: t.quantity,
    unitPrice: t.unitPrice,
    amount: t.amount,
    fees: t.fees,
    taxes: t.taxes,
    ratio: t.ratio,
    fxRate: t.fxRate,
  };
}

/** Fallback de taxas anuais (%) caso a série do BCB não esteja disponível. */
const FALLBACK_ANNUAL: Record<RateIndex, number> = { PRE: 0, CDI: 10.5, SELIC: 10.5, IPCA: 4.5 };

interface Ctx {
  fx: number;
  series: Map<RateIndex, IndexPoint[]>;
  asOf: Date;
  /** fechamento mensal por ativo (moeda do ativo), chave "YYYY-MM" */
  priceHist: Map<string, Map<string, number>>;
  /** USD/BRL mensal, chave "YYYY-MM" */
  fxHist: Map<string, number>;
}

function fixedIncomePrice(asset: Asset, txs: FinTx[], qty: number, ctx: Ctx, asOf = ctx.asOf): number | null {
  if (!asset.rateIndex || asset.rate === null || qty <= 0) return null;
  let bought = D(0);
  let gross = D(0);
  for (const t of txs) {
    if (t.type !== "BUY" || t.date > asOf) continue;
    const q = D(t.quantity);
    const principal = q.mul(D(t.unitPrice));
    const f = fixedIncomeFactor({
      start: t.date,
      asOf,
      index: asset.rateIndex,
      rate: D(asset.rate),
      maturity: asset.maturity,
      series: ctx.series.get(asset.rateIndex),
      fallbackAnnual: FALLBACK_ANNUAL[asset.rateIndex],
    });
    bought = bought.add(q);
    gross = gross.add(principal.mul(f));
  }
  if (bought.isZero()) return null;
  // valor por unidade (média dos lotes ainda corrigidos)
  return gross.div(bought).toNumber();
}

function buildView(txs: TxFull[], ctx: Ctx, snapshots: Map<string, number>): PortfolioView {
  const fin = txs.map(toFin);
  const byAsset = new Map<string, { asset: TxFull["asset"] & object; txs: FinTx[] }>();
  const accountName = new Map<string, string>();
  for (const t of txs) {
    accountName.set(t.brokerAccountId, brokerName(t.brokerAccount));
    if (!t.asset) continue;
    const g = byAsset.get(t.asset.id) ?? { asset: t.asset, txs: [] };
    g.txs.push(toFin(t));
    byAsset.set(t.asset.id, g);
  }

  const rows: PositionRow[] = [];
  const closed: PositionRow[] = [];
  let lastQuoteAt: Date | null = null;

  for (const { asset, txs: atx } of byAsset.values()) {
    const pos = computePosition(atx);
    const qty = pos.quantity.toNumber();
    const fxToBase = asset.currency === "USD" ? ctx.fx : 1;
    let price: number | null = null;
    let hasQuote = false;
    if (asset.assetClass === "FIXED_INCOME") {
      price = fixedIncomePrice(asset, atx, qty, ctx);
      hasQuote = price !== null;
    } else if (asset.quote) {
      price = Number(asset.quote.price);
      hasQuote = true;
      if (!lastQuoteAt || asset.quote.fetchedAt > lastQuoteAt) lastQuoteAt = asset.quote.fetchedAt;
    } else if (asset.manualPrice !== null) {
      price = Number(asset.manualPrice);
      hasQuote = true;
    }
    const val = valuePosition(pos, price, fxToBase);
    const brokers = [...computePositionsByBroker(atx).entries()]
      .filter(([, p]) => p.quantity.gt(0))
      .map(([id, p]) => ({
        brokerAccountId: id,
        name: accountName.get(id) ?? "—",
        quantity: p.quantity.toNumber(),
        avgPrice: p.avgPrice.toNumber(),
      }));

    const row: PositionRow = {
      assetId: asset.id,
      ticker: asset.ticker,
      name: asset.name,
      assetClass: asset.assetClass,
      currency: asset.currency,
      quantity: qty,
      avgPrice: pos.avgPrice.toNumber(),
      price: val.price.toNumber(),
      hasQuote,
      quoteAt: asset.quote?.fetchedAt.toISOString() ?? null,
      changePercent: asset.assetClass === "FIXED_INCOME" ? null : asset.quote?.changePercent ? Number(asset.quote.changePercent) : null,
      costBase: pos.totalCostBase.toNumber(),
      marketValueBase: val.marketValueBase.toNumber(),
      unrealizedBase: val.unrealizedPnLBase.toNumber(),
      returnPct: val.returnPct.toNumber(),
      incomeBase: pos.incomeBase.toNumber(),
      realizedBase: pos.realizedPnLBase.toNumber(),
      weight: 0,
      brokers,
      warnings: pos.warnings,
    };
    (qty > 0 ? rows : closed).push(row);
  }

  const marketValue = rows.reduce((s, r) => s + r.marketValueBase, 0);
  const invested = rows.reduce((s, r) => s + r.costBase, 0);
  for (const r of rows) r.weight = marketValue ? (r.marketValueBase / marketValue) * 100 : 0;
  rows.sort((a, b) => b.marketValueBase - a.marketValueBase);

  const realized = [...rows, ...closed].reduce((s, r) => s + r.realizedBase, 0);
  const income = [...rows, ...closed].reduce((s, r) => s + r.incomeBase, 0);
  const yearAgo = new Date(ctx.asOf.getTime() - 365 * 86_400_000);
  const income12m = incomeTotal(fin, yearAgo, ctx.asOf).toNumber();

  const cash: CashRow[] = computeCashBalances(fin)
    .map((c) => ({
      brokerAccountId: c.brokerAccountId,
      name: accountName.get(c.brokerAccountId) ?? "—",
      currency: c.currency,
      balance: c.balance.toNumber(),
      balanceBase: c.balance.toNumber() * (c.currency === "USD" ? ctx.fx : 1),
    }))
    .filter((c) => Math.abs(c.balance) > 0.005)
    .sort((a, b) => b.balanceBase - a.balanceBase);
  const cashTotal = cash.reduce((s, c) => s + c.balanceBase, 0);

  const dayChange = rows.reduce((s, r) => {
    if (r.changePercent === null) return s;
    return s + r.marketValueBase * (r.changePercent / (100 + r.changePercent));
  }, 0);

  // Alocação por classe
  const classMap = new Map<AssetClass, number>();
  for (const r of rows) classMap.set(r.assetClass, (classMap.get(r.assetClass) ?? 0) + r.marketValueBase);
  const byClass = [...classMap.entries()]
    .map(([k, v]) => ({ key: k, label: k, value: v, weight: marketValue ? (v / marketValue) * 100 : 0 }))
    .sort((a, b) => b.value - a.value);

  // Alocação por corretora (posições a preço de mercado)
  const brokerMap = new Map<string, number>();
  for (const r of rows) {
    const fxToBase = r.currency === "USD" ? ctx.fx : 1;
    for (const b of r.brokers) brokerMap.set(b.brokerAccountId, (brokerMap.get(b.brokerAccountId) ?? 0) + b.quantity * r.price * fxToBase);
  }
  const byBroker = [...brokerMap.entries()]
    .map(([k, v]) => ({ key: k, label: accountName.get(k) ?? "—", value: v, weight: marketValue ? (v / marketValue) * 100 : 0 }))
    .sort((a, b) => b.value - a.value);

  // Evolução: custo investido ao fim de cada mês + patrimônio registrado (snapshots)
  const evolution: EvolutionRow[] = [];
  if (fin.length) {
    const first = fin.reduce((m, t) => (t.date < m ? t.date : m), fin[0].date);
    const start = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), 1));
    const minStart = new Date(Date.UTC(ctx.asOf.getUTCFullYear(), ctx.asOf.getUTCMonth() - 23, 1));
    let cursor = start < minStart ? minStart : start;
    const curKey = monthKey(ctx.asOf);
    while (monthKey(cursor) <= curKey) {
      const monthEnd = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 0));
      const key = monthKey(cursor);
      let inv = 0;
      let mv = 0;
      for (const { asset, txs: atx } of byAsset.values()) {
        const upTo = atx.filter((t) => t.date <= monthEnd);
        if (!upTo.length) continue;
        const pos = computePosition(upTo);
        const q = pos.quantity.toNumber();
        inv += pos.totalCostBase.toNumber();
        if (q <= 0) continue;
        // preço no fim do mês: curva (renda fixa) > fechamento mensal > custo médio (fallback)
        let px: number | null = null;
        if (asset.assetClass === "FIXED_INCOME") px = fixedIncomePrice(asset, upTo, q, ctx, monthEnd);
        else px = ctx.priceHist.get(asset.id)?.get(key) ?? null;
        if (px === null) {
          mv += pos.totalCostBase.toNumber();
          continue;
        }
        const fx = asset.currency === "USD" ? (ctx.fxHist.get(key) ?? ctx.fx) : 1;
        mv += q * px * fx;
      }
      evolution.push({
        month: key,
        invested: inv,
        marketValue: key === curKey ? marketValue : (snapshots.get(key) ?? mv),
      });
      cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1));
    }
  }

  const unrealized = marketValue - invested;
  return {
    totals: {
      invested,
      marketValue,
      unrealized,
      unrealizedPct: invested ? (unrealized / invested) * 100 : 0,
      realized,
      income,
      income12m,
      cash: cashTotal,
      equity: marketValue + cashTotal,
      dayChange,
      dayChangePct: marketValue - dayChange ? (dayChange / (marketValue - dayChange)) * 100 : 0,
      totalReturn: unrealized + realized + income,
    },
    positions: rows,
    closedPositions: closed,
    cash,
    byClass,
    byBroker,
    incomeMonthly: incomeByMonth(fin, 12, ctx.asOf),
    evolution,
    fx: ctx.fx,
    lastQuoteAt: lastQuoteAt?.toISOString() ?? null,
    txCount: txs.length,
  };
}

async function loadContext(userId: string): Promise<Ctx> {
  const [fxRow, rates, hist, fxh] = await Promise.all([
    prisma.fxRate.findUnique({ where: { pair: "USDBRL" } }),
    prisma.indexRate.findMany({ orderBy: { date: "asc" } }),
    prisma.priceHistory.findMany({ where: { asset: { userId } } }),
    prisma.fxHistory.findMany({ where: { pair: "USDBRL" } }),
  ]);
  const priceHist = new Map<string, Map<string, number>>();
  for (const h of hist) {
    const m = priceHist.get(h.assetId) ?? new Map<string, number>();
    m.set(monthKey(h.date), Number(h.close));
    priceHist.set(h.assetId, m);
  }
  const fxHist = new Map(fxh.map((r) => [monthKey(r.date), Number(r.rate)]));
  const series = new Map<RateIndex, IndexPoint[]>();
  for (const r of rates) {
    const list = series.get(r.index) ?? [];
    list.push({ date: r.date, value: r.value });
    series.set(r.index, list);
  }
  return { fx: fxRow ? Number(fxRow.rate) : 5, series, asOf: new Date(), priceHist, fxHist };
}

const txInclude = {
  asset: { include: { quote: true } },
  brokerAccount: { select: { id: true, nickname: true, broker: { select: { name: true } } } },
} as const;

/** Visão consolidada (todas as carteiras) ou de uma carteira específica. */
export async function getPortfolioView(userId: string, portfolioId?: string): Promise<PortfolioView> {
  const where = { portfolio: { userId }, ...(portfolioId ? { portfolioId } : {}) };
  const [txs, ctx, snaps] = await Promise.all([
    prisma.transaction.findMany({ where, include: txInclude, orderBy: [{ date: "asc" }, { createdAt: "asc" }] }),
    loadContext(userId),
    prisma.portfolioSnapshot.findMany({
      where: { portfolio: { userId }, ...(portfolioId ? { portfolioId } : {}) },
      orderBy: { date: "asc" },
    }),
  ]);

  // último snapshot de cada mês, somado entre carteiras
  const lastPerPortfolioMonth = new Map<string, number>();
  for (const s of snaps) lastPerPortfolioMonth.set(`${s.portfolioId}|${monthKey(s.date)}`, Number(s.marketValue));
  const snapshots = new Map<string, number>();
  for (const [k, v] of lastPerPortfolioMonth) {
    const m = k.split("|")[1];
    snapshots.set(m, (snapshots.get(m) ?? 0) + v);
  }

  return buildView(txs as TxFull[], ctx, snapshots);
}

/** Registra a foto do dia (patrimônio x investido) de cada carteira do usuário. */
export async function recordSnapshots(userId: string) {
  const [txs, ctx] = await Promise.all([
    prisma.transaction.findMany({ where: { portfolio: { userId } }, include: txInclude, orderBy: [{ date: "asc" }, { createdAt: "asc" }] }),
    loadContext(userId),
  ]);
  const byPortfolio = new Map<string, TxFull[]>();
  for (const t of txs as TxFull[]) {
    const list = byPortfolio.get(t.portfolioId) ?? [];
    list.push(t);
    byPortfolio.set(t.portfolioId, list);
  }
  const today = new Date(Date.UTC(ctx.asOf.getUTCFullYear(), ctx.asOf.getUTCMonth(), ctx.asOf.getUTCDate()));
  for (const [portfolioId, list] of byPortfolio) {
    const v = buildView(list, ctx, new Map());
    await prisma.portfolioSnapshot.upsert({
      where: { portfolioId_date: { portfolioId, date: today } },
      create: { portfolioId, date: today, invested: v.totals.invested, marketValue: v.totals.marketValue },
      update: { invested: v.totals.invested, marketValue: v.totals.marketValue },
    });
  }
}
