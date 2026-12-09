import type Decimal from "decimal.js";

export type TxType =
  | "BUY"
  | "SELL"
  | "LEND_FEE"
  | "DIVIDEND"
  | "JCP"
  | "FII_INCOME"
  | "INTEREST"
  | "DEPOSIT"
  | "WITHDRAW"
  | "SPLIT"
  | "GROUPING"
  | "BONUS"
  | "CAPITAL_RETURN"
  | "INCOME_REFUND";

export type Num = number | string | Decimal | { toString(): string };

/** Operação normalizada para o motor de cálculo (independente do Prisma). */
export interface FinTx {
  id: string;
  date: Date;
  type: TxType;
  brokerAccountId: string;
  assetId?: string | null;
  currency?: "BRL" | "USD";
  quantity: Num;
  unitPrice: Num;
  amount: Num;
  fees: Num;
  taxes: Num;
  ratio: Num | null;
  /** câmbio para a moeda base (1 quando a operação já está em BRL) */
  fxRate: Num;
}

export interface Position {
  quantity: Decimal;
  /** preço médio na moeda do ativo */
  avgPrice: Decimal;
  /** custo da posição atual na moeda do ativo */
  totalCost: Decimal;
  /** custo da posição atual na moeda base (câmbio histórico) */
  totalCostBase: Decimal;
  /** lucro realizado em vendas, na moeda do ativo */
  realizedPnL: Decimal;
  /** lucro realizado em vendas, na moeda base */
  realizedPnLBase: Decimal;
  /** proventos + aluguéis líquidos de impostos, na moeda do ativo */
  income: Decimal;
  /** proventos + aluguéis líquidos, na moeda base */
  incomeBase: Decimal;
  warnings: string[];
}

export const INCOME_TYPES: TxType[] = ["DIVIDEND", "JCP", "FII_INCOME", "INTEREST", "LEND_FEE", "INCOME_REFUND"];
export const TRADE_TYPES: TxType[] = ["BUY", "SELL"];
export const CASH_TYPES: TxType[] = ["DEPOSIT", "WITHDRAW"];
export const CORPORATE_TYPES: TxType[] = ["SPLIT", "GROUPING", "BONUS"];
