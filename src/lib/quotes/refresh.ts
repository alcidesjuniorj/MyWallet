import "server-only";
import type { Asset, AssetClass, RateIndex } from "@prisma/client";
import { prisma } from "@/lib/db";
import { INDICATORS_BY_CLASS, appliesTo, dyFromDividends } from "@/lib/fundamentals";
import { mapLimit, type Quote } from "./http";
import {
  brapiQuotes,
  coingeckoQuotes,
  sgsSeries,
  SGS_SERIES,
  usdBrl,
  yahooDividends,
  yahooFundamentals,
  yahooMonthly,
  yahooQuote,
  yahooSymbol,
} from "./providers";

const QUOTE_TTL_MS = 15 * 60 * 1000;
const B3 = ["STOCK_BR", "FII", "ETF_BR", "BDR"];

/** Atualiza o câmbio USD/BRL se estiver velho. Retorna a taxa vigente. */
export async function refreshFx(force = false): Promise<number> {
  const current = await prisma.fxRate.findUnique({ where: { pair: "USDBRL" } });
  if (!force && current && Date.now() - current.fetchedAt.getTime() < QUOTE_TTL_MS) return Number(current.rate);
  const rate = await usdBrl();
  if (!rate) return current ? Number(current.rate) : 5;
  await prisma.fxRate.upsert({
    where: { pair: "USDBRL" },
    create: { pair: "USDBRL", rate },
    update: { rate, fetchedAt: new Date() },
  });
  return rate;
}

function convert(q: Quote, to: "BRL" | "USD", usdbrl: number): Quote {
  if (q.currency === to) return q;
  const price = q.currency === "USD" ? q.price * usdbrl : q.price / usdbrl;
  return { ...q, price, currency: to };
}

export interface RefreshResult {
  updated: number;
  failed: string[];
  fx: number;
}

/** Atualiza as cotações dos ativos do usuário (com cache de 15 min, a menos que force=true). */
export async function refreshQuotes(userId: string, force = false): Promise<RefreshResult> {
  const fx = await refreshFx(force);
  const assets = await prisma.asset.findMany({
    where: { userId, quoteSource: { in: ["YAHOO", "BRAPI", "COINGECKO"] } },
    include: { quote: true },
  });
  const stale = assets.filter((a) => force || !a.quote || Date.now() - a.quote.fetchedAt.getTime() > QUOTE_TTL_MS);
  const results = new Map<string, Quote>();

  // 1) brapi para B3 (se houver token)
  const b3 = stale.filter((a) => B3.includes(a.assetClass));
  const brapi = await brapiQuotes(b3.map((a) => a.ticker));
  for (const a of b3) {
    const q = brapi.get(a.ticker);
    if (q) results.set(a.id, q);
  }

  // 2) CoinGecko para cripto com id
  const gecko = stale.filter((a) => a.quoteSource === "COINGECKO" && a.externalId);
  const gq = await coingeckoQuotes(gecko.map((a) => a.externalId!));
  for (const a of gecko) {
    const q = gq.get(a.externalId!);
    if (q) results.set(a.id, q);
  }

  // 3) Yahoo para o restante (e fallback de tudo que falhou acima)
  const rest = stale.filter((a) => !results.has(a.id));
  await mapLimit(rest, 6, async (a: Asset) => {
    const q = await yahooQuote(yahooSymbol(a));
    if (q) results.set(a.id, q);
  });

  const failed: string[] = [];
  for (const a of stale) {
    const raw = results.get(a.id);
    if (!raw) {
      failed.push(a.ticker);
      continue;
    }
    const q = convert(raw, a.currency, fx);
    await prisma.priceQuote.upsert({
      where: { assetId: a.id },
      create: { assetId: a.id, price: q.price, currency: q.currency, changePercent: q.changePercent },
      update: { price: q.price, currency: q.currency, changePercent: q.changePercent, fetchedAt: new Date() },
    });
  }

  await refreshIndexRates(userId).catch(() => undefined);
  await refreshHistory(userId).catch(() => undefined);
  await refreshFundamentals(userId).catch(() => undefined);

  return { updated: stale.length - failed.length, failed, fx };
}

const FUNDAMENTALS_TTL_MS = 24 * 60 * 60 * 1000;
const FUNDAMENTAL_CLASSES = (Object.keys(INDICATORS_BY_CLASS) as AssetClass[]).filter((c) => INDICATORS_BY_CLASS[c].length > 0);

/**
 * Indicadores automáticos (P/L, P/VP pelo Yahoo; DY calculado pelos dividendos de 12 meses).
 * Atualiza no máximo uma vez a cada 24 h por ativo e nunca toca nos valores manuais.
 */
export async function refreshFundamentals(userId: string) {
  const assets = await prisma.asset.findMany({
    where: { userId, quoteSource: { in: ["YAHOO", "BRAPI"] }, assetClass: { in: FUNDAMENTAL_CLASSES } },
    include: { quote: true, fundamentals: true },
  });
  const stale = assets.filter((a) => !a.fundamentals?.autoFetchedAt || Date.now() - a.fundamentals.autoFetchedAt.getTime() > FUNDAMENTALS_TTL_MS);
  const now = new Date();

  await mapLimit(stale, 4, async (a) => {
    const symbol = yahooSymbol(a);
    const wantsRatios = appliesTo(a.assetClass, "pe") || appliesTo(a.assetClass, "pb");
    const [ratios, divs] = await Promise.all([
      wantsRatios ? yahooFundamentals(symbol) : Promise.resolve(null),
      appliesTo(a.assetClass, "dy") ? yahooDividends(symbol) : Promise.resolve(null),
    ]);
    // nada respondeu: mantém o último valor e tenta de novo na próxima atualização
    if ((!wantsRatios || !ratios) && !divs) return;
    const prev = a.fundamentals;
    // fonte que falhou mantém o valor anterior; indicador que não se aplica fica vazio
    const data = {
      peAuto: !appliesTo(a.assetClass, "pe") ? null : ratios ? ratios.pe : (prev?.peAuto ?? null),
      pbAuto: !appliesTo(a.assetClass, "pb") ? null : ratios ? ratios.pb : (prev?.pbAuto ?? null),
      dyAuto: divs ? dyFromDividends(divs, a.quote ? Number(a.quote.price) : null, now) : (prev?.dyAuto ?? null),
      autoFetchedAt: now,
    };
    await prisma.assetFundamentals.upsert({ where: { assetId: a.id }, create: { assetId: a.id, ...data }, update: data });
  });
}

const monthStart = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));

/**
 * Garante o histórico mensal de preços (e do câmbio USD/BRL) desde a primeira operação de cada ativo,
 * para reconstruir a evolução patrimonial. Busca só o que falta: ativos sem histórico ou com mês anterior ausente.
 */
export async function refreshHistory(userId: string) {
  const assets = await prisma.asset.findMany({
    where: { userId, quoteSource: { in: ["YAHOO", "BRAPI", "COINGECKO"] } },
    select: {
      id: true,
      ticker: true,
      assetClass: true,
      externalId: true,
      currency: true,
      transactions: { select: { date: true }, orderBy: { date: "asc" }, take: 1 },
      history: { select: { date: true }, orderBy: { date: "asc" } },
    },
  });
  const prevMonth = monthStart(new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 1, 1)));
  const firsts = assets.flatMap((a) => (a.transactions[0] ? [monthStart(a.transactions[0].date)] : []));
  const earliest = firsts.length ? new Date(Math.min(...firsts.map((d) => d.getTime()))) : null;

  const todo = assets.filter((a) => {
    const first = a.transactions[0]?.date;
    if (!first) return false;
    const need = monthStart(first);
    const have = a.history;
    if (!have.length) return true;
    return have[0].date > need || have[have.length - 1].date < prevMonth;
  });

  // câmbio mensal
  if (earliest) {
    const fxHave = await prisma.fxHistory.aggregate({ where: { pair: "USDBRL" }, _min: { date: true }, _max: { date: true } });
    if (!fxHave._min.date || fxHave._min.date > earliest || !fxHave._max.date || fxHave._max.date < prevMonth) {
      const fx = await yahooMonthly("BRL=X", earliest);
      for (const p of fx?.points ?? []) {
        await prisma.fxHistory.upsert({
          where: { pair_date: { pair: "USDBRL", date: p.date } },
          create: { pair: "USDBRL", date: p.date, rate: p.close },
          update: { rate: p.close },
        });
      }
    }
  }
  if (!todo.length) return;

  const fxRows = await prisma.fxHistory.findMany({ where: { pair: "USDBRL" } });
  const fxByMonth = new Map(fxRows.map((r) => [r.date.toISOString().slice(0, 7), Number(r.rate)]));
  const fxNow = await refreshFx();

  await mapLimit(todo, 4, async (a) => {
    const from = monthStart(a.transactions[0].date);
    const symbol = a.externalId && a.externalId.includes("-") ? a.externalId : yahooSymbol(a);
    const series = await yahooMonthly(symbol, from);
    if (!series) return;
    for (const p of series.points) {
      let close = p.close;
      if (series.currency !== a.currency) {
        const fx = fxByMonth.get(p.date.toISOString().slice(0, 7)) ?? fxNow;
        close = series.currency === "USD" ? close * fx : close / fx;
      }
      await prisma.priceHistory.upsert({
        where: { assetId_date: { assetId: a.id, date: p.date } },
        create: { assetId: a.id, date: p.date, close },
        update: { close },
      });
    }
  });
}

/** Garante as séries de CDI/SELIC/IPCA necessárias para marcar a renda fixa do usuário. */
export async function refreshIndexRates(userId: string) {
  const fixed = await prisma.asset.findMany({
    where: { userId, assetClass: "FIXED_INCOME", rateIndex: { in: ["CDI", "SELIC", "IPCA"] } },
    select: { rateIndex: true, transactions: { select: { date: true }, orderBy: { date: "asc" }, take: 1 } },
  });
  const earliest = new Map<RateIndex, Date>();
  for (const f of fixed) {
    const d = f.transactions[0]?.date;
    if (!d || !f.rateIndex) continue;
    const cur = earliest.get(f.rateIndex);
    if (!cur || d < cur) earliest.set(f.rateIndex, d);
  }

  const today = new Date();
  for (const [index, firstNeeded] of earliest) {
    const code = SGS_SERIES[index as keyof typeof SGS_SERIES];
    const agg = await prisma.indexRate.aggregate({ where: { index }, _min: { date: true }, _max: { date: true } });
    const ranges: Array<[Date, Date]> = [];
    const from = new Date(Date.UTC(firstNeeded.getUTCFullYear(), firstNeeded.getUTCMonth() - (index === "IPCA" ? 1 : 0), 1));
    if (!agg._min.date || agg._min.date > from) ranges.push([from, agg._min.date ? new Date(agg._min.date.getTime() - 86_400_000) : today]);
    const staleAfter = index === "IPCA" ? 20 : 1; // dias
    if (agg._max.date && today.getTime() - agg._max.date.getTime() > staleAfter * 86_400_000)
      ranges.push([new Date(agg._max.date.getTime() + 86_400_000), today]);

    for (const [a, b] of ranges) {
      if (a > b) continue;
      const rows = await sgsSeries(code, a, b);
      if (rows.length)
        await prisma.indexRate.createMany({
          data: rows.map((r) => ({ index, date: r.date, value: r.value })),
          skipDuplicates: true,
        });
    }
  }
}
