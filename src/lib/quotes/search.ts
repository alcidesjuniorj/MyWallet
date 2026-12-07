import type { AssetClass, QuoteSource } from "@prisma/client";
import { getJson } from "./http";

export interface AssetSearchResult {
  ticker: string;
  name: string;
  assetClass: AssetClass;
  currency: "BRL" | "USD";
  quoteSource: QuoteSource;
  externalId: string | null;
  exchange: string;
}

interface YahooSearch {
  quotes?: Array<{
    symbol: string;
    shortname?: string;
    longname?: string;
    quoteType?: string;
    exchange?: string;
    exchDisp?: string;
    industry?: string;
  }>;
}

const US_EXCHANGES = new Set(["NMS", "NYQ", "NGM", "NCM", "ASE", "PCX", "BTS", "NAS", "NYS"]);

function classifyB3(ticker: string, name: string, quoteType?: string): AssetClass {
  if (quoteType === "ETF") return "ETF_BR";
  if (/\b(FII|imobili[aá]ri)/i.test(name)) return "FII";
  if (/(32|33|34|35|39)$/.test(ticker)) return "BDR";
  return "STOCK_BR";
}

/** Nome e tipo (EQUITY/ETF) de um código da B3 no Yahoo; null se não encontrado ou fora do ar. */
export async function lookupB3Ticker(ticker: string): Promise<{ name: string; quoteType?: string } | null> {
  const data = await getJson<YahooSearch>(
    `https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(`${ticker}.SA`)}&quotesCount=5&newsCount=0&listsCount=0`,
    6000,
  );
  const hit = data?.quotes?.find((q) => q.symbol === `${ticker}.SA`);
  return hit ? { name: hit.longname || hit.shortname || ticker, quoteType: hit.quoteType } : null;
}

export async function searchAssets(q: string): Promise<AssetSearchResult[]> {
  const query = q.trim();
  if (query.length < 2) return [];

  const [yahoo, gecko] = await Promise.all([
    getJson<YahooSearch>(
      `https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=12&newsCount=0&listsCount=0`,
      6000,
    ),
    getJson<{ coins?: Array<{ id: string; symbol: string; name: string; market_cap_rank?: number }> }>(
      `https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(query)}`,
      3000,
    ),
  ]);

  const results: AssetSearchResult[] = [];
  const seen = new Set<string>();
  const push = (r: AssetSearchResult) => {
    const key = `${r.assetClass === "CRYPTO" ? "C" : "A"}:${r.ticker}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push(r);
  };

  for (const it of yahoo?.quotes ?? []) {
    const name = it.longname || it.shortname || it.symbol;
    if (it.symbol.endsWith(".SA") && (it.quoteType === "EQUITY" || it.quoteType === "ETF")) {
      const ticker = it.symbol.replace(/\.SA$/, "");
      push({
        ticker,
        name,
        assetClass: classifyB3(ticker, name, it.quoteType),
        currency: "BRL",
        quoteSource: "YAHOO",
        externalId: null,
        exchange: "B3",
      });
    } else if (it.quoteType === "CRYPTOCURRENCY" && /-USD$/.test(it.symbol)) {
      push({
        ticker: it.symbol.replace(/-USD$/, ""),
        name: name.replace(/ USD$/, ""),
        assetClass: "CRYPTO",
        currency: "BRL",
        quoteSource: "YAHOO",
        externalId: it.symbol,
        exchange: "Cripto",
      });
    } else if (!it.symbol.includes(".") && US_EXCHANGES.has(it.exchange ?? "") && (it.quoteType === "EQUITY" || it.quoteType === "ETF")) {
      push({
        ticker: it.symbol,
        name,
        assetClass: it.quoteType === "ETF" ? "ETF_US" : /REIT/i.test(it.industry ?? "") ? "REIT" : "STOCK_US",
        currency: "USD",
        quoteSource: "YAHOO",
        externalId: null,
        exchange: it.exchDisp ?? "EUA",
      });
    }
  }

  for (const c of (gecko?.coins ?? []).slice(0, 5)) {
    push({
      ticker: c.symbol.toUpperCase(),
      name: c.name,
      assetClass: "CRYPTO",
      currency: "BRL",
      quoteSource: "COINGECKO",
      externalId: c.id,
      exchange: "Cripto",
    });
  }

  return results.slice(0, 12);
}
