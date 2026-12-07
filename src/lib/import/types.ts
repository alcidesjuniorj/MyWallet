import type { AssetClass } from "@prisma/client";

/** Tipos compartilhados entre a análise (servidor) e a tela de importação (cliente). */

export type ImportRowStatus = "new" | "imported" | "duplicate" | "error";

export interface ImportPreviewRow {
  line: number;
  date: string;
  type: "BUY" | "SELL";
  rawCode: string;
  ticker: string;
  fractional: boolean;
  instKey: string;
  quantity: number;
  price: number;
  value: number;
  status: ImportRowStatus;
  message?: string;
}

export interface ImportPreviewBroker {
  key: string;
  /** nome no catálogo (ex.: Toro Investimentos) */
  name: string;
  /** nomes como vieram no arquivo */
  rawNames: string[];
  rows: number;
  /** id da conta escolhida ou "new" (criar conta nesta corretora) */
  accountId: string;
  /** como a conta foi escolhida */
  matchedBy: "override" | "alias" | "name" | "new";
}

export interface ImportPreviewAsset {
  ticker: string;
  rawCodes: string[];
  rows: number;
  exists: boolean;
  name: string;
  assetClass: AssetClass;
  /** quantidade líquida importada (compras - vendas válidas) */
  netQuantity: number;
}

export interface ImportPreviewDeposit {
  brokerKey: string;
  date: string;
  amount: number;
}

export interface ImportPreview {
  fileName: string;
  portfolioId: string;
  period: { from: string; to: string } | null;
  counts: Record<ImportRowStatus, number> & { total: number; buys: number; sells: number; parseErrors: number };
  totalValue: { buys: number; sells: number };
  brokers: ImportPreviewBroker[];
  assets: ImportPreviewAsset[];
  rows: ImportPreviewRow[];
  parseErrors: { line: number; message: string }[];
  deposits: ImportPreviewDeposit[];
  accounts: { id: string; name: string; brokerName: string }[];
}

export interface ImportOverrides {
  /** chave da instituição → id da conta ou "new" */
  accounts?: Record<string, string>;
  /** ticker → classe e nome para ativos novos */
  assets?: Record<string, { assetClass: AssetClass; name: string }>;
}

export interface ImportResult {
  batchId: string;
  imported: number;
  skipped: number;
  depositsCreated: number;
  assetsCreated: number;
  accountsCreated: number;
}
