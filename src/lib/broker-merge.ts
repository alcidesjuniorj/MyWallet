import type { TransactionType } from "@prisma/client";
import { INCOME_TYPES } from "@/lib/finance/types";

/** Junção de contas de corretora: detecção de lançamentos repetidos entre as duas contas. */

export interface MergeTx {
  id: string;
  assetId: string | null;
  type: TransactionType;
  /** YYYY-MM-DD */
  date: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  /** veio de um lote de importação */
  imported: boolean;
}

export interface MergeDuplicate {
  source: MergeTx;
  target: MergeTx;
  /** lançamento sugerido para exclusão */
  deleteId: string;
  /** a caixa vem marcada (só quando uma cópia é manual e a outra importada) */
  preselected: boolean;
}

// lançamentos comparados pelo valor: proventos e devolução de capital
const BY_AMOUNT: TransactionType[] = [...INCOME_TYPES, "CAPITAL_RETURN"];
const r8 = (n: number) => Math.round(n * 1e8) / 1e8;

function keyOf(t: MergeTx): string | null {
  if (!t.assetId) return null;
  if (t.type === "BUY" || t.type === "SELL") return `${t.assetId}|${t.type}|${t.date}|${r8(t.quantity)}|${r8(t.unitPrice)}`;
  if (BY_AMOUNT.includes(t.type)) return `${t.assetId}|${t.type}|${t.date}|${r8(t.amount)}`;
  return null;
}

export function findMergeDuplicates(source: MergeTx[], target: MergeTx[]): MergeDuplicate[] {
  const pool = new Map<string, MergeTx[]>();
  for (const t of target) {
    const k = keyOf(t);
    if (k) pool.set(k, [...(pool.get(k) ?? []), t]);
  }
  const out: MergeDuplicate[] = [];
  for (const s of source) {
    const k = keyOf(s);
    const match = k ? pool.get(k)?.shift() : undefined;
    if (!match) continue;
    const oneImported = s.imported !== match.imported;
    out.push({
      source: s,
      target: match,
      deleteId: oneImported ? (s.imported ? match.id : s.id) : s.id,
      preselected: oneImported,
    });
  }
  return out;
}
