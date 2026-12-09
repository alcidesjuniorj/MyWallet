import { D, Decimal, ZERO } from "./decimal";
import { INCOME_TYPES, type FinTx, type Position } from "./types";

/** Ordena por data e, em empate, mantém a ordem de inserção. */
export function sortTxs<T extends FinTx>(txs: T[]): T[] {
  return txs
    .map((t, i) => ({ t, i }))
    .sort((a, b) => a.t.date.getTime() - b.t.date.getTime() || a.i - b.i)
    .map((x) => x.t);
}

export function emptyPosition(): Position {
  return {
    quantity: ZERO,
    avgPrice: ZERO,
    totalCost: ZERO,
    totalCostBase: ZERO,
    realizedPnL: ZERO,
    realizedPnLBase: ZERO,
    income: ZERO,
    incomeBase: ZERO,
    warnings: [],
  };
}

/**
 * Calcula a posição de UM ativo pelo método do custo médio ponderado
 * (padrão da Receita Federal): corretagem/taxas compõem o custo de aquisição,
 * vendas não alteram o preço médio, e o preço médio é reiniciado ao zerar a posição.
 */
export function computePosition(txs: FinTx[]): Position {
  let qty: Decimal = ZERO;
  let cost: Decimal = ZERO;
  let costBase: Decimal = ZERO;
  let realized: Decimal = ZERO;
  let realizedBase: Decimal = ZERO;
  let income: Decimal = ZERO;
  let incomeBase: Decimal = ZERO;
  const warnings: string[] = [];

  for (const t of sortTxs(txs)) {
    const q = D(t.quantity);
    const p = D(t.unitPrice);
    const fees = D(t.fees);
    const taxes = D(t.taxes);
    const fx = D(t.fxRate).isZero() ? new Decimal(1) : D(t.fxRate);

    switch (t.type) {
      case "BUY": {
        const c = q.mul(p).add(fees);
        cost = cost.add(c);
        costBase = costBase.add(c.mul(fx));
        qty = qty.add(q);
        break;
      }
      case "SELL": {
        let sellQty = q;
        if (sellQty.gt(qty)) {
          warnings.push(
            `Venda de ${q.toString()} em ${t.date.toISOString().slice(0, 10)} excede a posição de ${qty.toString()}`,
          );
          sellQty = qty;
        }
        if (qty.isZero()) break;
        const avg = cost.div(qty);
        const fraction = sellQty.div(qty);
        const costOut = cost.mul(fraction);
        const costBaseOut = costBase.mul(fraction);
        const proceeds = sellQty.mul(p).sub(fees).sub(taxes);
        realized = realized.add(proceeds.sub(sellQty.mul(avg)));
        realizedBase = realizedBase.add(proceeds.mul(fx).sub(costBaseOut));
        cost = cost.sub(costOut);
        costBase = costBase.sub(costBaseOut);
        qty = qty.sub(sellQty);
        if (qty.isZero()) {
          cost = ZERO;
          costBase = ZERO;
        }
        break;
      }
      case "SPLIT": {
        const r = D(t.ratio);
        if (r.gt(0)) qty = qty.mul(r);
        break;
      }
      case "GROUPING": {
        const r = D(t.ratio);
        if (r.gt(0)) qty = qty.div(r);
        break;
      }
      case "BONUS": {
        const c = q.mul(p);
        qty = qty.add(q);
        cost = cost.add(c);
        costBase = costBase.add(c.mul(fx));
        break;
      }
      case "CAPITAL_RETURN": {
        // devolução de capital: reduz o custo; o que passar do custo é lucro realizado
        const a = D(t.amount);
        if (qty.isZero()) warnings.push(`Devolução de capital em ${t.date.toISOString().slice(0, 10)} sem posição`);
        // moeda do ativo e moeda base tratadas à parte: com câmbio diferente da compra, uma pode zerar antes da outra
        if (a.lte(cost)) cost = cost.sub(a);
        else {
          realized = realized.add(a.sub(cost));
          cost = ZERO;
        }
        const aBase = a.mul(fx);
        if (aBase.lte(costBase)) costBase = costBase.sub(aBase);
        else {
          realizedBase = realizedBase.add(aBase.sub(costBase));
          costBase = ZERO;
        }
        break;
      }
      default: {
        if (INCOME_TYPES.includes(t.type)) {
          const net = D(t.amount).sub(taxes);
          income = income.add(net);
          incomeBase = incomeBase.add(net.mul(fx));
        }
      }
    }
  }

  return {
    quantity: qty,
    avgPrice: qty.isZero() ? ZERO : cost.div(qty),
    totalCost: cost,
    totalCostBase: costBase,
    realizedPnL: realized,
    realizedPnLBase: realizedBase,
    income,
    incomeBase,
    warnings,
  };
}

/** Posição do ativo separada por conta de corretora. */
export function computePositionsByBroker(txs: FinTx[]): Map<string, Position> {
  const groups = new Map<string, FinTx[]>();
  for (const t of txs) {
    const list = groups.get(t.brokerAccountId) ?? [];
    list.push(t);
    groups.set(t.brokerAccountId, list);
  }
  const result = new Map<string, Position>();
  for (const [k, list] of groups) result.set(k, computePosition(list));
  return result;
}
