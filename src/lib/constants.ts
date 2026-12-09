import type { AssetClass, QuoteSource, RateIndex, TransactionType } from "@prisma/client";

export const ASSET_CLASS_LABEL: Record<AssetClass, string> = {
  STOCK_BR: "Ações",
  FII: "FIIs",
  ETF_BR: "ETFs (B3)",
  BDR: "BDRs",
  STOCK_US: "Stocks",
  REIT: "REITs",
  ETF_US: "ETFs (EUA)",
  CRYPTO: "Cripto",
  FIXED_INCOME: "Renda Fixa",
};

/**
 * Cor por classe = slot fixo da paleta categórica validada (CSS vars --series-N em globals.css,
 * com passo próprio para o modo escuro). A cor segue a entidade, nunca a posição no ranking.
 */
export const ASSET_CLASS_COLOR: Record<AssetClass, string> = {
  STOCK_BR: "var(--series-1)",
  STOCK_US: "var(--series-2)",
  FII: "var(--series-3)",
  CRYPTO: "var(--series-4)",
  BDR: "var(--series-5)",
  FIXED_INCOME: "var(--series-6)",
  ETF_BR: "var(--series-7)",
  REIT: "var(--series-8)",
  ETF_US: "var(--series-other)",
};

/** Cor para a i-ésima entidade estável (ex.: corretoras em ordem de cadastro); acima de 8 → "Outras". */
export const seriesColor = (i: number) => (i < 8 ? `var(--series-${i + 1})` : "var(--series-other)");

export const ASSET_CLASSES = Object.keys(ASSET_CLASS_LABEL) as AssetClass[];

export const DEFAULT_CURRENCY: Record<AssetClass, "BRL" | "USD"> = {
  STOCK_BR: "BRL",
  FII: "BRL",
  ETF_BR: "BRL",
  BDR: "BRL",
  STOCK_US: "USD",
  REIT: "USD",
  ETF_US: "USD",
  CRYPTO: "BRL",
  FIXED_INCOME: "BRL",
};

export const DEFAULT_SOURCE: Record<AssetClass, QuoteSource> = {
  STOCK_BR: "YAHOO",
  FII: "YAHOO",
  ETF_BR: "YAHOO",
  BDR: "YAHOO",
  STOCK_US: "YAHOO",
  REIT: "YAHOO",
  ETF_US: "YAHOO",
  CRYPTO: "COINGECKO",
  FIXED_INCOME: "FIXED_INCOME",
};

export const TX_LABEL: Record<TransactionType, string> = {
  BUY: "Compra",
  SELL: "Venda",
  LEND_FEE: "Aluguel (BTC)",
  DIVIDEND: "Dividendo",
  JCP: "JCP",
  FII_INCOME: "Rendimento FII",
  INTEREST: "Juros",
  DEPOSIT: "Depósito",
  WITHDRAW: "Saque",
  SPLIT: "Desdobramento",
  GROUPING: "Grupamento",
  BONUS: "Bonificação",
  CAPITAL_RETURN: "Devolução de capital",
  INCOME_REFUND: "Reembolso de provento",
};

export type TxGroup = "trade" | "income" | "cash" | "corporate";

export const TX_GROUP: Record<TransactionType, TxGroup> = {
  BUY: "trade",
  SELL: "trade",
  LEND_FEE: "income",
  DIVIDEND: "income",
  JCP: "income",
  FII_INCOME: "income",
  INTEREST: "income",
  DEPOSIT: "cash",
  WITHDRAW: "cash",
  SPLIT: "corporate",
  GROUPING: "corporate",
  BONUS: "corporate",
  CAPITAL_RETURN: "corporate",
  INCOME_REFUND: "income",
};

export const TX_TYPES = Object.keys(TX_LABEL) as TransactionType[];

export const RATE_INDEX_LABEL: Record<RateIndex, string> = {
  PRE: "Prefixado",
  CDI: "% do CDI",
  SELIC: "% da SELIC",
  IPCA: "IPCA +",
};

/** Ordem de empilhamento = ordem dos slots (pares adjacentes validados). */
export const INCOME_SERIES: { type: TransactionType; color: string }[] = [
  { type: "DIVIDEND", color: "var(--series-1)" },
  { type: "JCP", color: "var(--series-2)" },
  { type: "FII_INCOME", color: "var(--series-3)" },
  { type: "INTEREST", color: "var(--series-4)" },
  { type: "LEND_FEE", color: "var(--series-5)" },
  { type: "INCOME_REFUND", color: "var(--series-6)" },
];

export const PORTFOLIO_COLORS = ["#10b981", "#3b82f6", "#8b5cf6", "#f59e0b", "#ef4444", "#ec4899", "#14b8a6", "#64748b"];
