import { D, Decimal, ZERO } from "./decimal";
import type { Position } from "./types";

export interface Valuation {
  price: Decimal;
  marketValue: Decimal;
  marketValueBase: Decimal;
  unrealizedPnLBase: Decimal;
  /** variação % sobre o custo (sem proventos) */
  returnPct: Decimal;
  /** retorno total: não realizado + realizado + proventos, na moeda base */
  totalReturnBase: Decimal;
}

export function valuePosition(
  pos: Position,
  price: Decimal | number | null,
  fxToBase: Decimal | number = 1,
): Valuation {
  const px = price === null ? pos.avgPrice : D(price);
  const fx = D(fxToBase);
  const mv = pos.quantity.mul(px);
  const mvBase = mv.mul(fx);
  const unrealized = mvBase.sub(pos.totalCostBase);
  return {
    price: px,
    marketValue: mv,
    marketValueBase: mvBase,
    unrealizedPnLBase: unrealized,
    returnPct: pos.totalCostBase.isZero() ? ZERO : mvBase.div(pos.totalCostBase).sub(1).mul(100),
    totalReturnBase: unrealized.add(pos.realizedPnLBase).add(pos.incomeBase),
  };
}
