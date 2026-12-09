import type { AssetClass } from "@prisma/client";

/** Tipos compartilhados entre a análise (servidor) e a tela de importação (cliente). */

export type ImportKind = "negociacao" | "proventos";

export type ImportRowStatus = "new" | "imported" | "duplicate" | "error" | "unsupported";

export type IncomeTxType = "DIVIDEND" | "JCP" | "FII_INCOME" | "INCOME_REFUND" | "CAPITAL_RETURN";

export interface ImportPreviewRow {
  /** identificador único na prévia (arquivo + linha) */
  id: string;
  file: string;
  line: number;
  date: string;
  rawCode: string;
  ticker: string;
  fractional: boolean;
  instKey: string;
  quantity: number;
  /** preço (negociação) ou preço unitário do provento */
  price: number;
  /** valor da negociação ou valor líquido do provento */
  value: number;
  status: ImportRowStatus;
  message?: string;
  /** negociação */
  type?: "BUY" | "SELL";
  /** proventos: evento como veio no arquivo e tipo de lançamento */
  event?: string;
  incomeType?: IncomeTxType | null;
  /** aviso informativo (ex.: quantidade diferente da posição) */
  warning?: string;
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
  /** negociação: quantidade líquida importada (compras - vendas válidas) */
  netQuantity: number;
  /** proventos: valor líquido a importar */
  incomeTotal: number;
}

export interface ImportPreviewDeposit {
  brokerKey: string;
  date: string;
  amount: number;
}

export interface ImportPreview {
  kind: ImportKind;
  fileNames: string[];
  portfolioId: string;
  period: { from: string; to: string } | null;
  counts: Record<ImportRowStatus, number> & { total: number; buys: number; sells: number; parseErrors: number };
  totalValue: { buys: number; sells: number };
  /** proventos: valor líquido das linhas novas, por tipo */
  incomeByType: Record<IncomeTxType, number>;
  brokers: ImportPreviewBroker[];
  assets: ImportPreviewAsset[];
  rows: ImportPreviewRow[];
  parseErrors: { file: string; line: number; message: string }[];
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
  kind: ImportKind;
  batchId: string;
  imported: number;
  skipped: number;
  depositsCreated: number;
  assetsCreated: number;
  accountsCreated: number;
}
