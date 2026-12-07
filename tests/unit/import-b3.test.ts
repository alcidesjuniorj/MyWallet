import { describe, expect, it } from "vitest";
import {
  findInvalidSells,
  guessAssetClass,
  institutionInfo,
  normalizeTicker,
  parseB3Negociacao,
  planAutoDeposits,
  type SimTx,
} from "@/lib/import/b3";

const HEADER = [
  "Data do Negócio",
  "Tipo de Movimentação",
  "Mercado",
  "Prazo/Vencimento",
  "Instituição",
  "Código de Negociação",
  "Quantidade",
  "Preço",
  "Valor",
];
const TORO = "TORO CTVM SA";

describe("normalizeTicker", () => {
  it("remove o F do fracionário", () => {
    expect(normalizeTicker("KLBN4F")).toEqual({ ticker: "KLBN4", fractional: true });
    expect(normalizeTicker("taee11f")).toEqual({ ticker: "TAEE11", fractional: true });
    expect(normalizeTicker("B3SA3F")).toEqual({ ticker: "B3SA3", fractional: true });
  });
  it("não altera códigos de lote", () => {
    expect(normalizeTicker("KLBN4")).toEqual({ ticker: "KLBN4", fractional: false });
    expect(normalizeTicker("XPLG11")).toEqual({ ticker: "XPLG11", fractional: false });
  });
});

describe("institutionInfo", () => {
  it("unifica as variações de nome da mesma corretora", () => {
    for (const n of ["TORO CTVM SA", "TORO CTVM LTDA", "TORO CORRETORA DE TITULOS E VALORES MOBILIARIOS S/A"])
      expect(institutionInfo(n)).toEqual({ key: "TORO", name: "Toro Investimentos", known: true });
    expect(institutionInfo("BANCO BTG PACTUAL S/A").key).toBe("BTG");
    expect(institutionInfo("BANCO BTG PACTUAL S.A.").key).toBe("BTG");
    expect(institutionInfo("SANTANDER CORRETORA DE TÍTULOS E VALORES MOBILIÁRIOS S.A.")).toEqual({
      key: "SANTANDER",
      name: "Santander Corretora",
      known: true,
    });
    expect(institutionInfo("XP INVESTIMENTOS CCTVM S/A").key).toBe("XP");
  });
  it("corretora desconhecida vira um nome limpo", () => {
    expect(institutionInfo("ORAMA DTVM S.A.")).toEqual({ key: "ORAMA", name: "Orama", known: false });
  });
});

describe("parseB3Negociacao", () => {
  it("lê as linhas, localizando colunas pelo cabeçalho", () => {
    const { rows, errors } = parseB3Negociacao([
      HEADER,
      ["27/03/2026", "Compra", "Mercado Fracionário", "-", "SANTANDER CORRETORA S.A.", "KLBN4F", 95, 3.85, 365.75],
      ["29/07/2025", "Venda", "Mercado à Vista", "-", TORO, "SAPR4", 400, 6.62, 2648],
      ["01/01/2025", "Transferência", "Mercado à Vista", "-", TORO, "SAPR4", 1, 1, 1],
      [null, null, null, null, null, null, null, null, null],
    ]);
    expect(errors).toHaveLength(1);
    expect(errors[0].line).toBe(4);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ date: "2026-03-27", type: "BUY", rawCode: "KLBN4F", ticker: "KLBN4", fractional: true, quantity: "95", price: "3.85", instKey: "SANTANDER" });
    expect(rows[1]).toMatchObject({ date: "2025-07-29", type: "SELL", ticker: "SAPR4", fractional: false, value: "2648" });
  });

  it("aceita colunas em outra ordem e números no formato brasileiro", () => {
    const { rows } = parseB3Negociacao([
      ["Código de Negociação", "Data do Negócio", "Instituição", "Tipo de Movimentação", "Quantidade", "Preço"],
      ["GARE11", "03/06/2026", TORO, "Compra", "1.200", "8,24"],
    ]);
    expect(rows[0]).toMatchObject({ ticker: "GARE11", quantity: "1200", price: "8.24", value: "9888" });
  });

  it("rejeita arquivo de outro formato", () => {
    expect(() => parseB3Negociacao([["foo", "bar"]])).toThrow(/não reconhecido/);
  });

  it("gera impressão digital estável e distingue linhas idênticas", () => {
    const line = ["08/05/2023", "Compra", "Mercado à Vista", "-", TORO, "DEVA11", 2, 50.33, 100.66];
    const a = parseB3Negociacao([HEADER, line, line]).rows;
    const b = parseB3Negociacao([HEADER, line]).rows;
    expect(a[0].importKey).not.toBe(a[1].importKey);
    expect(b[0].importKey).toBe(a[0].importKey);
    // a variação do nome da corretora não muda a impressão digital
    const c = parseB3Negociacao([HEADER, [...line.slice(0, 4), "TORO CTVM LTDA", ...line.slice(5)]]).rows;
    expect(c[0].importKey).toBe(a[0].importKey);
  });
});

describe("guessAssetClass", () => {
  it("classifica pelo código e pelos dados do Yahoo", () => {
    expect(guessAssetClass("GARE11")).toBe("FII");
    expect(guessAssetClass("HASH11", { quoteType: "ETF" })).toBe("ETF_BR");
    expect(guessAssetClass("TAEE11")).toBe("STOCK_BR");
    expect(guessAssetClass("KLBN4")).toBe("STOCK_BR");
    expect(guessAssetClass("AAPL34")).toBe("BDR");
  });
});

const tx = (p: Partial<SimTx> & Pick<SimTx, "type" | "date">): SimTx => ({
  id: Math.random().toString(36),
  brokerAccountId: "toro",
  assetId: "SAPR4",
  quantity: 0,
  unitPrice: 0,
  amount: 0,
  fees: 0,
  taxes: 0,
  ratio: null,
  fxRate: 1,
  currency: "BRL",
  ...p,
});
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

describe("findInvalidSells", () => {
  it("lote + fracionário somados permitem a venda (caso SAPR4 do arquivo)", () => {
    const txs: SimTx[] = [
      tx({ ref: 0, type: "BUY", date: d("2021-01-21"), quantity: 100, unitPrice: 4 }),
      tx({ ref: 1, type: "BUY", date: d("2021-08-13"), quantity: 300, unitPrice: 3.9 }),
      tx({ ref: 2, type: "SELL", date: d("2025-07-29"), quantity: 400, unitPrice: 6.62 }),
    ];
    expect(findInvalidSells(txs).size).toBe(0);
  });

  it("recusa venda maior que a posição na conta, considerando operações existentes", () => {
    const txs: SimTx[] = [
      tx({ type: "BUY", date: d("2024-01-01"), quantity: 50, unitPrice: 4 }),
      tx({ ref: 0, type: "SELL", date: d("2024-02-01"), quantity: 60, unitPrice: 5 }),
      tx({ ref: 1, type: "BUY", date: d("2024-02-01"), quantity: 5, unitPrice: 5, brokerAccountId: "btg" }),
    ];
    const invalid = findInvalidSells(txs);
    expect([...invalid.keys()]).toEqual([0]);
    expect(invalid.get(0)!.toNumber()).toBe(50);
  });

  it("no mesmo dia, a compra vem antes da venda", () => {
    const txs: SimTx[] = [
      tx({ ref: 0, type: "SELL", date: d("2024-02-01"), quantity: 10, unitPrice: 5 }),
      tx({ ref: 1, type: "BUY", date: d("2024-02-01"), quantity: 10, unitPrice: 5 }),
    ];
    expect(findInvalidSells(txs).size).toBe(0);
  });
});

describe("planAutoDeposits", () => {
  it("cria aportes só quando o saldo ficaria negativo", () => {
    const txs: SimTx[] = [
      tx({ type: "DEPOSIT", date: d("2024-01-01"), amount: 100 }),
      tx({ ref: 0, type: "BUY", date: d("2024-01-02"), quantity: 10, unitPrice: 8 }), // saldo 20
      tx({ ref: 1, type: "BUY", date: d("2024-01-03"), quantity: 10, unitPrice: 5.005 }), // -30,05 → aporte 30,05
      tx({ ref: 2, type: "SELL", date: d("2024-02-01"), quantity: 10, unitPrice: 10 }), // +100
      tx({ ref: 3, type: "BUY", date: d("2024-02-02"), quantity: 10, unitPrice: 9 }), // 10
    ];
    expect(planAutoDeposits(txs)).toEqual([{ brokerAccountId: "toro", date: "2024-01-03", amount: "30.05" }]);
  });

  it("agrupa o déficit do dia em um único aporte e não mexe em dias sem importação", () => {
    const txs: SimTx[] = [
      tx({ type: "WITHDRAW", date: d("2024-01-01"), amount: 10 }), // existente: -10, sem aporte
      tx({ ref: 0, type: "BUY", date: d("2024-01-05"), quantity: 1, unitPrice: 20 }),
      tx({ ref: 1, type: "BUY", date: d("2024-01-05"), quantity: 1, unitPrice: 30 }),
    ];
    expect(planAutoDeposits(txs)).toEqual([{ brokerAccountId: "toro", date: "2024-01-05", amount: "60" }]);
  });
});
