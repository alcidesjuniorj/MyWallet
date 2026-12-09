import { describe, expect, it } from "vitest";
import {
  checkIncomeQuantity,
  detectB3Report,
  incomeKindOf,
  incomeTxType,
  parseB3Proventos,
  splitProduct,
} from "@/lib/import/b3-proventos";
import type { FinTx } from "@/lib/finance/types";

const HEADER = ["Produto", "Pagamento", "Tipo de Evento", "Instituição", "Quantidade", "Preço unitário", "Valor líquido"];
const BTG = "BANCO BTG PACTUAL S/A";
const TAEE = "TAEE4 - TRANSMISSORA ALIANCA DE ENERGIA ELETRICA S/A";

/** Igual ao arquivo real de 2020, inclusive o rodapé "Total". */
const SHEET_2020 = [
  HEADER,
  [TAEE, "28/12/2020", "Juros Sobre Capital Próprio", BTG, "30", 0.05, 1.34],
  ["SANB4 - BANCO SANTANDER (BRASIL) S.A.", "23/12/2020", "Juros Sobre Capital Próprio", BTG, "20", 0.14, 2.39],
  ["XPIN11 - FII XP INDL", "23/12/2020", "Rendimento", BTG, "1", 0.62, 0.62],
  [TAEE, "25/11/2020", "Dividendo", BTG, "10", 0.4, 3.97],
  [TAEE, "25/11/2020", "Juros Sobre Capital Próprio", BTG, "10", 0.06, 0.48],
  [null, null, null, null, null, null, null],
  [null, null, null, null, null, null, "Total"],
  [null, null, null, null, null, null, 8.8],
];

describe("splitProduct", () => {
  it("separa código e nome", () => {
    expect(splitProduct(TAEE)).toEqual({ code: "TAEE4", name: "TRANSMISSORA ALIANCA DE ENERGIA ELETRICA S/A" });
    expect(splitProduct("XPIN11 - FII XP INDL")).toEqual({ code: "XPIN11", name: "FII XP INDL" });
  });
  it("mantém ' - ' que faça parte do nome", () => {
    expect(splitProduct("ABCD11 - FII ABC - RECEBIVEIS").name).toBe("FII ABC - RECEBIVEIS");
  });
  it("aceita produto sem nome", () => {
    expect(splitProduct("klbn4")).toEqual({ code: "KLBN4", name: "" });
  });
});

describe("tipos de evento", () => {
  it("mapeia dividendo, JCP e rendimento; o resto não é suportado", () => {
    expect(incomeKindOf("Dividendo")).toBe("DIVIDEND");
    expect(incomeKindOf("Juros Sobre Capital Próprio")).toBe("JCP");
    expect(incomeKindOf("JUROS SOBRE CAPITAL PROPRIO")).toBe("JCP");
    expect(incomeKindOf("Rendimento")).toBe("INCOME");
    expect(incomeKindOf("Reembolso")).toBe("REFUND");
    expect(incomeKindOf("Amortização")).toBe("CAPITAL_RETURN");
    expect(incomeKindOf("RESTITUIÇÃO DE CAPITAL")).toBe("CAPITAL_RETURN");
    expect(incomeKindOf("Leilão de Fração")).toBe("UNSUPPORTED");
  });
  it("rendimento vira Rendimento de FII só para FII", () => {
    expect(incomeTxType("INCOME", "FII")).toBe("FII_INCOME");
    expect(incomeTxType("INCOME", "STOCK_BR")).toBe("DIVIDEND");
    expect(incomeTxType("JCP", "STOCK_BR")).toBe("JCP");
    expect(incomeTxType("UNSUPPORTED", "FII")).toBeNull();
    expect(incomeTxType("REFUND", "STOCK_BR")).toBe("INCOME_REFUND");
    expect(incomeTxType("CAPITAL_RETURN", "FII")).toBe("CAPITAL_RETURN");
    expect(incomeTxType("CAPITAL_RETURN", "FIXED_INCOME")).toBeNull();
  });
});

describe("parseB3Proventos", () => {
  it("lê o arquivo de 2020 e ignora o rodapé", () => {
    const { rows, errors } = parseB3Proventos(SHEET_2020);
    expect(errors).toEqual([]);
    expect(rows).toHaveLength(5);
    expect(rows[0]).toMatchObject({
      line: 2,
      date: "2020-12-28",
      kind: "JCP",
      ticker: "TAEE4",
      productName: "TRANSMISSORA ALIANCA DE ENERGIA ELETRICA S/A",
      instKey: "BTG",
      quantity: "30",
      unitPrice: "0.05",
      netValue: "1.34",
    });
    expect(rows[2]).toMatchObject({ ticker: "XPIN11", kind: "INCOME" });
    const total = rows.reduce((s, r) => s + Number(r.netValue), 0);
    expect(total.toFixed(2)).toBe("8.80");
  });

  it("remove o F do fracionário e lê amortização, reembolso sem quantidade e não suportados", () => {
    const { rows } = parseB3Proventos([
      HEADER,
      ["KLBN4F - KLABIN S/A", "10/05/2024", "Dividendo", "TORO CTVM SA", "9", 0.1, 0.9],
      ["GARE11 - FII GUARDIAN", "15/06/2024", "Amortização", "TORO CTVM SA", "100", 0.05, 5],
      ["KLBN4 - KLABIN S.A.", "16/05/2024", "Reembolso", "TORO CTVM SA", "-", "-", 10.74],
      ["KLBN4 - KLABIN S.A.", "16/05/2024", "Leilão de Fração", "TORO CTVM SA", "-", "-", 1.2],
    ]);
    expect(rows[0]).toMatchObject({ rawCode: "KLBN4F", ticker: "KLBN4" });
    expect(rows[1]).toMatchObject({ kind: "CAPITAL_RETURN", eventRaw: "Amortização" });
    expect(rows[2]).toMatchObject({ kind: "REFUND", quantity: "0", netValue: "10.74" });
    expect(rows[3]).toMatchObject({ kind: "UNSUPPORTED" });
  });

  it("reporta linha com dados faltando", () => {
    const { rows, errors } = parseB3Proventos([HEADER, [TAEE, "data ruim", "Dividendo", BTG, "10", 0.4, 3.97]]);
    expect(rows).toHaveLength(0);
    expect(errors[0]).toMatchObject({ line: 2 });
  });

  it("impressão digital estável, independente do nome da instituição, com ordinal para linhas iguais", () => {
    const line = [TAEE, "25/11/2020", "Dividendo", BTG, "10", 0.4, 3.97];
    const a = parseB3Proventos([HEADER, line, line]).rows;
    expect(a[0].importKey).not.toBe(a[1].importKey);
    expect(a[0].importKey).toMatch(/^b3p:/);
    const b = parseB3Proventos([HEADER, [...line.slice(0, 3), "BANCO BTG PACTUAL S.A.", ...line.slice(4)]]).rows;
    expect(b[0].importKey).toBe(a[0].importKey);
  });
});

describe("detectB3Report", () => {
  it("distingue Negociação e Proventos", () => {
    expect(detectB3Report(SHEET_2020)).toBe("proventos");
    expect(
      detectB3Report([
        ["Data do Negócio", "Tipo de Movimentação", "Mercado", "Instituição", "Código de Negociação", "Quantidade", "Preço", "Valor"],
      ]),
    ).toBe("negociacao");
    expect(detectB3Report([["foo"]])).toBeNull();
  });
});

describe("checkIncomeQuantity", () => {
  const buy = (date: string, quantity: number): FinTx => ({
    id: date,
    date: new Date(`${date}T00:00:00.000Z`),
    type: "BUY",
    brokerAccountId: "btg",
    assetId: "TAEE4",
    quantity,
    unitPrice: 10,
    amount: 0,
    fees: 0,
    taxes: 0,
    ratio: null,
    fxRate: 1,
  });
  // TAEE4 no BTG: 10 em 12/11/2020 e +20 em 23/11/2020
  const txs = [buy("2020-11-12", 10), buy("2020-11-23", 20)];

  it("aceita a quantidade da data-com, anterior ao pagamento", () => {
    expect(checkIncomeQuantity(txs, "2020-11-25", "10")).toEqual({ ok: true }); // data-com antes da 2ª compra
    expect(checkIncomeQuantity(txs, "2020-12-28", "30")).toEqual({ ok: true });
  });
  it("avisa quando a quantidade não bate ou não há posição", () => {
    expect(checkIncomeQuantity(txs, "2020-12-28", "40")).toEqual({ ok: false, positionAtPayment: 30, hasPosition: true });
    expect(checkIncomeQuantity([], "2020-12-28", "30")).toEqual({ ok: false, positionAtPayment: 0, hasPosition: false });
  });
});
