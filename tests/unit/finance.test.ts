import { describe, expect, it } from "vitest";
import { computeCashBalances } from "@/lib/finance/cash";
import { incomeByMonth } from "@/lib/finance/income";
import { businessDaysBetween, fixedIncomeFactor } from "@/lib/finance/fixedIncome";
import { computePosition } from "@/lib/finance/position";
import { valuePosition } from "@/lib/finance/valuation";
import { INCOME_TYPES, type FinTx } from "@/lib/finance/types";
import { INCOME_SERIES, TX_GROUP, TX_LABEL } from "@/lib/constants";

const base: Omit<FinTx, "id" | "type"> = {
  date: new Date("2025-03-10"),
  brokerAccountId: "xp",
  quantity: 0,
  unitPrice: 0,
  amount: 0,
  fees: 0,
  taxes: 0,
  ratio: null,
  fxRate: 1,
};
let n = 0;
const tx = (p: Partial<FinTx> & Pick<FinTx, "type">): FinTx => ({ id: String(++n), ...base, ...p });

describe("saldo em corretora", () => {
  it("depósito - compra - saque + venda + proventos, por conta e moeda", () => {
    const bal = computeCashBalances([
      tx({ type: "DEPOSIT", amount: 10000 }),
      tx({ type: "BUY", quantity: 100, unitPrice: 30, fees: 5 }),
      tx({ type: "SELL", quantity: 50, unitPrice: 40, fees: 5 }),
      tx({ type: "DIVIDEND", amount: 80 }),
      tx({ type: "JCP", amount: 100, taxes: 15 }),
      tx({ type: "WITHDRAW", amount: 1000 }),
      tx({ type: "DEPOSIT", amount: 500, brokerAccountId: "avenue", currency: "USD" }),
    ]);
    const xp = bal.find((b) => b.brokerAccountId === "xp")!;
    // 10000 - 3005 + 1995 + 80 + 85 - 1000 = 8155
    expect(xp.balance.toNumber()).toBe(8155);
    const avenue = bal.find((b) => b.brokerAccountId === "avenue")!;
    expect(avenue.currency).toBe("USD");
    expect(avenue.balance.toNumber()).toBe(500);
  });
});

describe("proventos por mês", () => {
  it("agrupa por mês e tipo e preenche meses vazios", () => {
    const rows = incomeByMonth(
      [
        tx({ type: "DIVIDEND", amount: 10, date: new Date("2025-01-15") }),
        tx({ type: "FII_INCOME", amount: 20, date: new Date("2025-01-20") }),
        tx({ type: "DIVIDEND", amount: 5, fxRate: 5, date: new Date("2025-03-01") }),
      ],
      3,
      new Date("2025-03-31"),
    );
    expect(rows.map((r) => r.month)).toEqual(["2025-01", "2025-02", "2025-03"]);
    expect(rows[0].total).toBe(30);
    expect(rows[1].total).toBe(0);
    expect(rows[2].DIVIDEND).toBe(25);
  });
});

describe("renda fixa", () => {
  it("conta dias úteis ignorando fins de semana", () => {
    // sex 2025-01-03 → sex 2025-01-10: seg..sex = 5
    expect(businessDaysBetween(new Date("2025-01-03"), new Date("2025-01-10"))).toBe(5);
  });

  it("prefixado: 10% a.a. em 252 dias úteis = 1,10", () => {
    const start = new Date("2025-01-01");
    let end = new Date(start);
    while (businessDaysBetween(start, end) < 252) end = new Date(end.getTime() + 86_400_000);
    expect(fixedIncomeFactor({ start, asOf: end, index: "PRE", rate: 10 }).toNumber()).toBeCloseTo(1.1, 10);
  });

  it("pós-fixado: 110% do CDI compõe a taxa diária", () => {
    const series = [
      { date: new Date("2025-01-06"), value: 0.05 },
      { date: new Date("2025-01-07"), value: 0.05 },
    ];
    const f = fixedIncomeFactor({
      start: new Date("2025-01-05"),
      asOf: new Date("2025-01-07"),
      index: "CDI",
      rate: 110,
      series,
    });
    expect(f.toNumber()).toBeCloseTo(1.00055 ** 2, 12);
  });

  it("não rende após o vencimento", () => {
    const a = fixedIncomeFactor({
      start: new Date("2025-01-01"),
      asOf: new Date("2026-01-01"),
      maturity: new Date("2025-06-30"),
      index: "PRE",
      rate: 12,
    });
    const b = fixedIncomeFactor({ start: new Date("2025-01-01"), asOf: new Date("2025-06-30"), index: "PRE", rate: 12 });
    expect(a.toNumber()).toBe(b.toNumber());
  });
});

describe("valorização", () => {
  it("converte para a moeda base e calcula rentabilidade", () => {
    const pos = computePosition([
      tx({ type: "BUY", quantity: 10, unitPrice: 100, fxRate: 5 }),
      tx({ type: "DIVIDEND", amount: 10, fxRate: 5 }),
    ]);
    const v = valuePosition(pos, 120, 5.5);
    expect(v.marketValueBase.toNumber()).toBe(6600);
    expect(v.unrealizedPnLBase.toNumber()).toBe(1600);
    expect(v.returnPct.toNumber()).toBe(32);
    expect(v.totalReturnBase.toNumber()).toBe(1650);
  });
});

describe("tipos novos", () => {
  it("classificação", () => {
    expect(INCOME_TYPES).toContain("INCOME_REFUND");
    expect(INCOME_TYPES).not.toContain("CAPITAL_RETURN");
    expect(TX_GROUP.CAPITAL_RETURN).toBe("corporate");
    expect(TX_GROUP.INCOME_REFUND).toBe("income");
    expect(TX_LABEL.CAPITAL_RETURN).toBe("Devolução de capital");
    expect(TX_LABEL.INCOME_REFUND).toBe("Reembolso de provento");
    expect(INCOME_SERIES.map((s) => s.type)).toContain("INCOME_REFUND");
    expect(INCOME_SERIES.map((s) => s.type)).not.toContain("CAPITAL_RETURN");
  });
});
