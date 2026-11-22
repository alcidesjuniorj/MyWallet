import { D, Decimal } from "./decimal";
import { INCOME_TYPES, type FinTx, type TxType } from "./types";

export const monthKey = (d: Date) => d.toISOString().slice(0, 7);

export type IncomeRow = { month: string; total: number } & Partial<Record<TxType, number>>;

/** Proventos líquidos agrupados por mês e tipo (moeda base). Inclui meses sem renda no intervalo. */
export function incomeByMonth(txs: FinTx[], months = 12, asOf = new Date()): IncomeRow[] {
  const keys: string[] = [];
  const start = new Date(Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth() - (months - 1), 1));
  for (let i = 0; i < months; i++) {
    keys.push(monthKey(new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, 1))));
  }
  const rows = new Map<string, IncomeRow>(keys.map((k) => [k, { month: k, total: 0 }]));
  for (const t of txs) {
    if (!INCOME_TYPES.includes(t.type)) continue;
    const row = rows.get(monthKey(t.date));
    if (!row) continue;
    const net = D(t.amount).sub(D(t.taxes)).mul(D(t.fxRate)).toNumber();
    row[t.type] = (row[t.type] ?? 0) + net;
    row.total += net;
  }
  return keys.map((k) => rows.get(k)!);
}

/** Total de proventos líquidos (moeda base) dentro de uma janela de datas. */
export function incomeTotal(txs: FinTx[], from?: Date, to?: Date): Decimal {
  return txs.reduce((acc, t) => {
    if (!INCOME_TYPES.includes(t.type)) return acc;
    if (from && t.date < from) return acc;
    if (to && t.date > to) return acc;
    return acc.add(D(t.amount).sub(D(t.taxes)).mul(D(t.fxRate)));
  }, new Decimal(0));
}
