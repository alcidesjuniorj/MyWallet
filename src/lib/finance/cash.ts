import { D, Decimal, ZERO } from "./decimal";
import { INCOME_TYPES, type FinTx } from "./types";

/** Efeito de caixa de uma operação, na moeda da operação. */
export function cashEffect(t: FinTx): Decimal {
  const q = D(t.quantity);
  const p = D(t.unitPrice);
  const fees = D(t.fees);
  const taxes = D(t.taxes);
  switch (t.type) {
    case "DEPOSIT":
      return D(t.amount);
    case "WITHDRAW":
      return D(t.amount).neg();
    case "BUY":
      return q.mul(p).add(fees).neg();
    case "SELL":
      return q.mul(p).sub(fees).sub(taxes);
    case "CAPITAL_RETURN":
      return D(t.amount);
    default:
      if (INCOME_TYPES.includes(t.type)) return D(t.amount).sub(taxes);
      return ZERO;
  }
}

export interface CashBalance {
  brokerAccountId: string;
  currency: "BRL" | "USD";
  balance: Decimal;
}

/** Saldo disponível para investimento por conta de corretora e moeda. */
export function computeCashBalances(txs: FinTx[]): CashBalance[] {
  const map = new Map<string, CashBalance>();
  for (const t of txs) {
    const currency = t.currency ?? "BRL";
    const key = `${t.brokerAccountId}|${currency}`;
    const cur = map.get(key) ?? { brokerAccountId: t.brokerAccountId, currency, balance: ZERO };
    cur.balance = cur.balance.add(cashEffect(t));
    map.set(key, cur);
  }
  return [...map.values()];
}

/** Aportes líquidos (depósitos - saques) na moeda base. */
export function netContributionsBase(txs: FinTx[]): Decimal {
  return txs.reduce((acc, t) => {
    if (t.type === "DEPOSIT") return acc.add(D(t.amount).mul(D(t.fxRate)));
    if (t.type === "WITHDRAW") return acc.sub(D(t.amount).mul(D(t.fxRate)));
    return acc;
  }, new Decimal(0));
}
