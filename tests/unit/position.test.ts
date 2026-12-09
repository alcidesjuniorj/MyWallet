import { describe, expect, it } from "vitest";
import { computePosition, computePositionsByBroker } from "@/lib/finance/position";
import type { FinTx } from "@/lib/finance/types";

let seq = 0;
function tx(p: Partial<FinTx> & Pick<FinTx, "type">): FinTx {
  seq++;
  return {
    id: `t${seq}`,
    date: new Date("2025-01-01"),
    brokerAccountId: "xp",
    quantity: 0,
    unitPrice: 0,
    amount: 0,
    fees: 0,
    taxes: 0,
    ratio: null,
    fxRate: 1,
    ...p,
  };
}

describe("computePosition — preço médio", () => {
  it("compras múltiplas incorporam taxas ao preço médio", () => {
    const pos = computePosition([
      tx({ type: "BUY", quantity: 100, unitPrice: 10, fees: 5 }),
      tx({ type: "BUY", quantity: 100, unitPrice: 20, fees: 5 }),
    ]);
    expect(pos.quantity.toNumber()).toBe(200);
    expect(pos.totalCost.toNumber()).toBe(3010);
    expect(pos.avgPrice.toNumber()).toBeCloseTo(15.05, 10);
  });

  it("venda parcial não altera o preço médio e apura lucro realizado", () => {
    const pos = computePosition([
      tx({ type: "BUY", quantity: 100, unitPrice: 10 }),
      tx({ type: "SELL", quantity: 40, unitPrice: 15, fees: 2 }),
    ]);
    expect(pos.quantity.toNumber()).toBe(60);
    expect(pos.avgPrice.toNumber()).toBe(10);
    expect(pos.totalCost.toNumber()).toBe(600);
    // 40*15 - 2 - 40*10 = 198
    expect(pos.realizedPnL.toNumber()).toBe(198);
  });

  it("zerar posição e recomprar reinicia o preço médio", () => {
    const pos = computePosition([
      tx({ type: "BUY", quantity: 10, unitPrice: 10 }),
      tx({ type: "SELL", quantity: 10, unitPrice: 12 }),
      tx({ type: "BUY", quantity: 5, unitPrice: 30 }),
    ]);
    expect(pos.quantity.toNumber()).toBe(5);
    expect(pos.avgPrice.toNumber()).toBe(30);
    expect(pos.realizedPnL.toNumber()).toBe(20);
  });

  it("desdobramento, grupamento e bonificação", () => {
    const pos = computePosition([
      tx({ type: "BUY", quantity: 100, unitPrice: 40 }),
      tx({ type: "SPLIT", ratio: 2 }),
    ]);
    expect(pos.quantity.toNumber()).toBe(200);
    expect(pos.avgPrice.toNumber()).toBe(20);

    const grp = computePosition([
      tx({ type: "BUY", quantity: 1000, unitPrice: 1 }),
      tx({ type: "GROUPING", ratio: 10 }),
    ]);
    expect(grp.quantity.toNumber()).toBe(100);
    expect(grp.avgPrice.toNumber()).toBe(10);

    const bon = computePosition([
      tx({ type: "BUY", quantity: 100, unitPrice: 11 }),
      tx({ type: "BONUS", quantity: 10, unitPrice: 0 }),
    ]);
    expect(bon.quantity.toNumber()).toBe(110);
    expect(bon.avgPrice.toNumber()).toBe(10);
  });

  it("venda acima da quantidade disponível é sinalizada", () => {
    const pos = computePosition([
      tx({ type: "BUY", quantity: 10, unitPrice: 10 }),
      tx({ type: "SELL", quantity: 15, unitPrice: 10 }),
    ]);
    expect(pos.warnings.length).toBe(1);
    expect(pos.quantity.toNumber()).toBe(0);
  });

  it("ativo em USD acumula custo na moeda base pelo câmbio da operação", () => {
    const pos = computePosition([
      tx({ type: "BUY", quantity: 10, unitPrice: 100, fxRate: 5 }),
      tx({ type: "BUY", quantity: 10, unitPrice: 200, fxRate: 6 }),
      tx({ type: "SELL", quantity: 10, unitPrice: 300, fxRate: 6 }),
    ]);
    expect(pos.avgPrice.toNumber()).toBe(150);
    expect(pos.totalCost.toNumber()).toBe(1500);
    // custo base: 5000 + 12000 = 17000 → metade vendida → 8500
    expect(pos.totalCostBase.toNumber()).toBe(8500);
  });

  it("proventos e aluguéis somam renda líquida de impostos", () => {
    const pos = computePosition([
      tx({ type: "BUY", quantity: 100, unitPrice: 10 }),
      tx({ type: "DIVIDEND", amount: 50 }),
      tx({ type: "JCP", amount: 100, taxes: 15 }),
      tx({ type: "LEND_FEE", amount: 10 }),
    ]);
    expect(pos.income.toNumber()).toBe(145);
  });
});

describe("computePositionsByBroker", () => {
  it("separa posição e preço médio por corretora", () => {
    const by = computePositionsByBroker([
      tx({ type: "BUY", quantity: 100, unitPrice: 10, brokerAccountId: "xp" }),
      tx({ type: "BUY", quantity: 100, unitPrice: 20, brokerAccountId: "btg" }),
      tx({ type: "SELL", quantity: 50, unitPrice: 25, brokerAccountId: "btg" }),
    ]);
    expect(by.get("xp")!.quantity.toNumber()).toBe(100);
    expect(by.get("xp")!.avgPrice.toNumber()).toBe(10);
    expect(by.get("btg")!.quantity.toNumber()).toBe(50);
    expect(by.get("btg")!.avgPrice.toNumber()).toBe(20);

    const consolidated = computePosition([
      tx({ type: "BUY", quantity: 100, unitPrice: 10, brokerAccountId: "xp" }),
      tx({ type: "BUY", quantity: 100, unitPrice: 20, brokerAccountId: "btg" }),
    ]);
    expect(consolidated.avgPrice.toNumber()).toBe(15);
  });
});

describe("computePosition — devolução de capital e reembolso", () => {
  it("devolução de capital reduz custo e mantém quantidade", () => {
    const pos = computePosition([tx({ type: "BUY", quantity: 100, unitPrice: 10 }), tx({ type: "CAPITAL_RETURN", amount: 150 })]);
    expect(pos.quantity.toNumber()).toBe(100);
    expect(pos.totalCost.toNumber()).toBe(850);
    expect(pos.avgPrice.toNumber()).toBe(8.5);
    expect(pos.income.toNumber()).toBe(0);
    expect(pos.realizedPnL.toNumber()).toBe(0);
  });
  it("devolução acima do custo zera o custo e o excedente é lucro realizado", () => {
    const pos = computePosition([tx({ type: "BUY", quantity: 10, unitPrice: 10 }), tx({ type: "CAPITAL_RETURN", amount: 130 })]);
    expect(pos.totalCost.toNumber()).toBe(0);
    expect(pos.realizedPnL.toNumber()).toBe(30);
  });
  it("devolução sem posição vira lucro realizado com advertência", () => {
    const pos = computePosition([tx({ type: "CAPITAL_RETURN", amount: 20 })]);
    expect(pos.realizedPnL.toNumber()).toBe(20);
    expect(pos.warnings.length).toBe(1);
  });
  it("devolução em USD reduz o custo em reais pelo câmbio", () => {
    const pos = computePosition([
      tx({ type: "BUY", quantity: 10, unitPrice: 10, fxRate: 5 }),
      tx({ type: "CAPITAL_RETURN", amount: 20, fxRate: 5 }),
    ]);
    expect(pos.totalCost.toNumber()).toBe(80);
    expect(pos.totalCostBase.toNumber()).toBe(400);
  });
  it("reembolso de provento soma em proventos", () => {
    const pos = computePosition([tx({ type: "BUY", quantity: 10, unitPrice: 10 }), tx({ type: "INCOME_REFUND", amount: 7 })]);
    expect(pos.income.toNumber()).toBe(7);
    expect(pos.totalCost.toNumber()).toBe(100);
  });
});

describe("computePosition — devolução de capital com câmbio diferente", () => {
  it("custo em reais nunca fica negativo quando o dólar sobe", () => {
    const pos = computePosition([
      tx({ type: "BUY", quantity: 10, unitPrice: 10, fxRate: 5 }),
      tx({ type: "CAPITAL_RETURN", amount: 90, fxRate: 6 }),
    ]);
    expect(pos.totalCost.toNumber()).toBe(10);
    expect(pos.totalCostBase.toNumber()).toBe(0);
    expect(pos.realizedPnLBase.toNumber()).toBe(40);
  });
});
