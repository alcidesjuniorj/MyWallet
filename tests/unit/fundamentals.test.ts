import { describe, expect, it } from "vitest";
import {
  CNPJ_CLASSES,
  INDICATORS_BY_CLASS,
  appliesTo,
  compareIndicator,
  dyFromDividends,
  effectiveIndicator,
  parseManualIndicator,
  sanitizeRatio,
} from "@/lib/fundamentals";

describe("indicadores", () => {
  it("aplicabilidade por classe", () => {
    expect(appliesTo("FII", "pe")).toBe(false);
    expect(appliesTo("FII", "pb")).toBe(true);
    expect(appliesTo("STOCK_BR", "pe")).toBe(true);
    expect(appliesTo("ETF_BR", "pb")).toBe(false);
    expect(INDICATORS_BY_CLASS.CRYPTO).toEqual([]);
    expect(INDICATORS_BY_CLASS.FIXED_INCOME).toEqual([]);
    expect(CNPJ_CLASSES).toEqual(["STOCK_BR", "FII", "ETF_BR", "BDR"]);
  });

  it("sanitizeRatio aceita só número finito positivo", () => {
    expect(sanitizeRatio(8.19)).toBe(8.19);
    for (const bad of [null, undefined, NaN, -3, 0, Infinity, "x"]) expect(sanitizeRatio(bad)).toBeNull();
  });

  it("DY dos últimos 12 meses em percentual", () => {
    const now = new Date("2026-12-08");
    const divs = [
      { date: new Date("2026-11-01"), amount: 0.3 },
      { date: new Date("2026-03-01"), amount: 0.5 },
      { date: new Date("2025-11-01"), amount: 9 }, // fora dos 12 meses
    ];
    expect(dyFromDividends(divs, 10, now)).toBeCloseTo(8, 6);
    expect(dyFromDividends(divs, 0, now)).toBeNull();
    expect(dyFromDividends(divs, null, now)).toBeNull();
    expect(dyFromDividends([], 10, now)).toBeNull();
  });

  it("manual prevalece sobre o automático; 0 manual é válido", () => {
    const at = new Date("2026-12-01");
    expect(effectiveIndicator(5, at, null, null)).toEqual({ value: 5, source: "auto", at });
    expect(effectiveIndicator(5, at, 0, at)).toEqual({ value: 0, source: "manual", at });
    expect(effectiveIndicator(null, null, null, null)).toBeNull();
  });

  it("campo manual: vazio = automático, 0 é válido, formato BR, inválido é recusado", () => {
    expect(parseManualIndicator("")).toBeNull();
    expect(parseManualIndicator(undefined)).toBeNull();
    expect(parseManualIndicator("  ")).toBeNull();
    expect(parseManualIndicator("0")).toBe(0);
    expect(parseManualIndicator("1,5")).toBe(1.5);
    expect(parseManualIndicator("1.234,56")).toBe(1234.56);
    expect(parseManualIndicator("8,5%")).toBe(8.5);
    expect(parseManualIndicator("abc")).toBe("invalid");
    expect(parseManualIndicator("-2")).toBe("invalid");
  });

  it("valores acima do limite da coluna (Decimal 14,4) são recusados", () => {
    expect(parseManualIndicator("99999999999")).toBe("invalid");
    expect(parseManualIndicator("999999999")).toBe(999999999);
    expect(sanitizeRatio(1e12)).toBeNull();
    expect(sanitizeRatio(999999999)).toBe(999999999);
    expect(dyFromDividends([{ date: new Date("2026-11-01"), amount: 1e6 }], 0.0001, new Date("2026-12-08"))).toBeNull();
  });

  it("ordenação deixa vazios no fim nas duas direções", () => {
    expect([3, null, 1].sort((a, b) => compareIndicator(a, b, "asc"))).toEqual([1, 3, null]);
    expect([3, null, 1].sort((a, b) => compareIndicator(a, b, "desc"))).toEqual([3, 1, null]);
  });
});
