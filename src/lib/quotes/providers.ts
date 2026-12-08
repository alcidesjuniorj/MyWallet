import type { AssetClass } from "@prisma/client";
import { sanitizeRatio } from "@/lib/fundamentals";
import { getJson, type Quote } from "./http";
import { YAHOO_UA, yahooSession } from "./yahoo-session";

const B3_CLASSES: AssetClass[] = ["STOCK_BR", "FII", "ETF_BR", "BDR"];

/** Símbolo do ativo no Yahoo Finance. */
export function yahooSymbol(a: { ticker: string; assetClass: AssetClass; externalId: string | null }) {
  if (a.externalId && a.externalId.includes("-")) return a.externalId; // ex.: BTC-USD
  if (B3_CLASSES.includes(a.assetClass)) return `${a.ticker}.SA`;
  if (a.assetClass === "CRYPTO") return `${a.ticker}-USD`;
  return a.ticker;
}

const asCurrency = (c: string | undefined): "BRL" | "USD" => (c === "BRL" ? "BRL" : "USD");

// ---------------------------------------------------------------- Yahoo Finance
interface YahooChart {
  chart: {
    result: Array<{
      meta: {
        currency?: string;
        regularMarketPrice?: number;
        regularMarketChangePercent?: number;
        chartPreviousClose?: number;
        previousClose?: number;
      };
    }> | null;
  };
}

export async function yahooQuote(symbol: string): Promise<Quote | null> {
  const data = await getJson<YahooChart>(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=1d`,
  );
  const meta = data?.chart?.result?.[0]?.meta;
  if (!meta?.regularMarketPrice) return null;
  const prev = meta.chartPreviousClose ?? meta.previousClose;
  return {
    price: meta.regularMarketPrice,
    currency: asCurrency(meta.currency),
    changePercent: meta.regularMarketChangePercent ?? (prev ? (meta.regularMarketPrice / prev - 1) * 100 : null),
  };
}

// ---------------------------------------------------------------- Yahoo: indicadores
type Raw = { raw?: number } | undefined;
interface YahooSummary {
  quoteSummary?: {
    result?: Array<{
      summaryDetail?: { trailingPE?: Raw };
      defaultKeyStatistics?: { priceToBook?: Raw };
    }> | null;
  };
}

/** P/L e P/VP pelo quoteSummary (exige sessão). Valores inválidos viram null. */
export async function yahooFundamentals(symbol: string): Promise<{ pe: number | null; pb: number | null } | null> {
  for (const force of [false, true]) {
    const s = await yahooSession(force);
    if (!s) return null;
    try {
      const res = await fetch(
        `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=summaryDetail,defaultKeyStatistics&crumb=${encodeURIComponent(s.crumb)}`,
        { headers: { "User-Agent": YAHOO_UA, Cookie: s.cookie, Accept: "application/json" }, signal: AbortSignal.timeout(8000), cache: "no-store" },
      );
      if (res.status === 401 || res.status === 403) continue; // sessão expirada: renova uma vez
      if (!res.ok) return null;
      const r = ((await res.json()) as YahooSummary).quoteSummary?.result?.[0];
      if (!r) return null;
      return { pe: sanitizeRatio(r.summaryDetail?.trailingPE?.raw), pb: sanitizeRatio(r.defaultKeyStatistics?.priceToBook?.raw) };
    } catch {
      return null;
    }
  }
  return null;
}

interface YahooDividends {
  chart: { result: Array<{ events?: { dividends?: Record<string, { amount?: number; date?: number }> } }> | null };
}

/** Dividendos pagos nos últimos 12 meses (data e valor por ação). */
export async function yahooDividends(symbol: string): Promise<{ date: Date; amount: number }[] | null> {
  const data = await getJson<YahooDividends>(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1y&interval=1d&events=div`,
  );
  const r = data?.chart?.result?.[0];
  if (!r) return null;
  return Object.values(r.events?.dividends ?? {})
    .filter((d) => typeof d.amount === "number" && typeof d.date === "number")
    .map((d) => ({ date: new Date(d.date! * 1000), amount: d.amount! }));
}

interface YahooHistory {
  chart: {
    result: Array<{
      meta: { currency?: string };
      timestamp?: number[];
      indicators: { quote: Array<{ close: Array<number | null> }> };
    }> | null;
  };
}

/** Fechamentos mensais desde `from` (data = 1º dia do mês, UTC). */
export async function yahooMonthly(symbol: string, from: Date): Promise<{ currency: "BRL" | "USD"; points: { date: Date; close: number }[] } | null> {
  const p1 = Math.floor(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1) / 1000);
  const p2 = Math.floor(Date.now() / 1000);
  const data = await getJson<YahooHistory>(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=${p1}&period2=${p2}&interval=1mo`,
    10000,
  );
  const r = data?.chart?.result?.[0];
  if (!r?.timestamp) return null;
  const closes = r.indicators.quote[0]?.close ?? [];
  const byMonth = new Map<string, { date: Date; close: number }>();
  r.timestamp.forEach((ts, i) => {
    const c = closes[i];
    if (c === null || c === undefined) return;
    const d = new Date(ts * 1000);
    // normaliza para o 1º dia do mês (o Yahoo às vezes retorna o 1º pregão ou fuso local)
    const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + (d.getUTCDate() > 20 ? 1 : 0), 1));
    byMonth.set(date.toISOString().slice(0, 7), { date, close: c });
  });
  return { currency: asCurrency(r.meta.currency), points: [...byMonth.values()] };
}

// ---------------------------------------------------------------- brapi.dev (B3)
interface BrapiResponse {
  results?: Array<{ symbol: string; regularMarketPrice?: number; regularMarketChangePercent?: number; currency?: string }>;
}

export async function brapiQuotes(tickers: string[]): Promise<Map<string, Quote>> {
  const out = new Map<string, Quote>();
  const token = process.env.BRAPI_TOKEN;
  if (!token || tickers.length === 0) return out;
  // plano gratuito: 1 ticker por requisição
  await Promise.all(
    tickers.map(async (t) => {
      const data = await getJson<BrapiResponse>(`https://brapi.dev/api/quote/${encodeURIComponent(t)}?token=${token}`);
      const r = data?.results?.[0];
      if (r?.regularMarketPrice)
        out.set(t, { price: r.regularMarketPrice, currency: "BRL", changePercent: r.regularMarketChangePercent ?? null });
    }),
  );
  return out;
}

// ---------------------------------------------------------------- CoinGecko (cripto)
export async function coingeckoQuotes(ids: string[]): Promise<Map<string, Quote>> {
  const out = new Map<string, Quote>();
  if (ids.length === 0) return out;
  const data = await getJson<Record<string, { brl?: number; brl_24h_change?: number }>>(
    `https://api.coingecko.com/api/v3/simple/price?ids=${ids.map(encodeURIComponent).join(",")}&vs_currencies=brl&include_24hr_change=true`,
    6000,
  );
  for (const [id, v] of Object.entries(data ?? {})) {
    if (v.brl) out.set(id, { price: v.brl, currency: "BRL", changePercent: v.brl_24h_change ?? null });
  }
  return out;
}

// ---------------------------------------------------------------- Câmbio (AwesomeAPI, fallback Yahoo)
export async function usdBrl(): Promise<number | null> {
  const data = await getJson<{ USDBRL?: { bid: string } }>("https://economia.awesomeapi.com.br/json/last/USD-BRL");
  const bid = Number(data?.USDBRL?.bid);
  if (bid > 0) return bid;
  const y = await yahooQuote("BRL=X");
  return y?.price ?? null;
}

// ---------------------------------------------------------------- Banco Central (SGS)
export const SGS_SERIES = { CDI: 12, SELIC: 11, IPCA: 433 } as const;

const br = (d: Date) =>
  `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;

/** Busca uma série do SGS no intervalo (dividindo em janelas de até 9 anos, limite da API). */
export async function sgsSeries(code: number, from: Date, to: Date): Promise<Array<{ date: Date; value: number }>> {
  const out: Array<{ date: Date; value: number }> = [];
  let start = from;
  while (start <= to) {
    const end = new Date(Math.min(to.getTime(), Date.UTC(start.getUTCFullYear() + 9, start.getUTCMonth(), start.getUTCDate())));
    const data = await getJson<Array<{ data: string; valor: string }>>(
      `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${code}/dados?formato=json&dataInicial=${br(start)}&dataFinal=${br(end)}`,
      15000,
    );
    for (const row of data ?? []) {
      const [d, m, y] = row.data.split("/").map(Number);
      out.push({ date: new Date(Date.UTC(y, m - 1, d)), value: Number(row.valor) });
    }
    start = new Date(end.getTime() + 86_400_000);
  }
  return out;
}
