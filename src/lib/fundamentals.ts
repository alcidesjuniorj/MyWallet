import type { AssetClass } from "@prisma/client";

/** Indicadores de mercado do ativo (compartilhado entre servidor e cliente). */

export type Indicator = "pe" | "pb" | "dy";

export const INDICATOR_LABEL: Record<Indicator, string> = { pe: "P/L", pb: "P/VP", dy: "DY" };

export const INDICATORS_BY_CLASS: Record<AssetClass, Indicator[]> = {
  STOCK_BR: ["pe", "pb", "dy"],
  BDR: ["pe", "pb", "dy"],
  STOCK_US: ["pe", "pb", "dy"],
  FII: ["pb", "dy"],
  REIT: ["pb", "dy"],
  ETF_BR: ["dy"],
  ETF_US: ["dy"],
  CRYPTO: [],
  FIXED_INCOME: [],
};

export const appliesTo = (c: AssetClass, i: Indicator) => INDICATORS_BY_CLASS[c].includes(i);

/** Classes brasileiras que têm CNPJ do emissor/fundo. */
export const CNPJ_CLASSES: AssetClass[] = ["STOCK_BR", "FII", "ETF_BR", "BDR"];

/** Maior valor aceito (cabe com folga na coluna Decimal(14, 4)). */
export const MAX_INDICATOR = 999_999_999;

/** Número finito, positivo e dentro do limite; qualquer outra coisa vira null. */
export function sanitizeRatio(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) && v > 0 && v <= MAX_INDICATOR ? v : null;
}

const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

/** Dividend yield dos últimos 12 meses, em percentual (ex.: 7.95). */
export function dyFromDividends(divs: { date: Date; amount: number }[], price: number | null, now: Date): number | null {
  if (!price || !(price > 0)) return null;
  const from = now.getTime() - YEAR_MS;
  const recent = divs.filter((d) => d.date.getTime() > from && d.date.getTime() <= now.getTime() && d.amount > 0);
  if (!recent.length) return null;
  const sum = recent.reduce((acc, d) => acc + d.amount, 0);
  return sanitizeRatio((sum / price) * 100);
}

export interface EffectiveIndicator {
  value: number;
  source: "auto" | "manual";
  at: Date | null;
}

/** O valor manual prevalece sempre que existir; senão o automático. */
export function effectiveIndicator(auto: number | null, autoAt: Date | null, manual: number | null, manualAt: Date | null): EffectiveIndicator | null {
  if (manual !== null && manual !== undefined) return { value: manual, source: "manual", at: manualAt };
  if (auto !== null && auto !== undefined) return { value: auto, source: "auto", at: autoAt };
  return null;
}

/** Campo manual do formulário: vazio → null (usar automático); número ≥ 0 em formato BR; senão "invalid". */
export function parseManualIndicator(v: string | null | undefined): number | null | "invalid" {
  let s = (v ?? "").trim().replace(/[%\s]/g, "");
  if (!s) return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(s)) return "invalid";
  const n = Number(s);
  return n <= MAX_INDICATOR ? n : "invalid";
}

/** Comparação para ordenação; valores ausentes sempre no fim. */
export function compareIndicator(a: number | null, b: number | null, dir: "asc" | "desc"): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return dir === "asc" ? a - b : b - a;
}
