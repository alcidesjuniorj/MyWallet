import { describe, expect, it } from "vitest";
import { findMergeDuplicates, type MergeTx } from "@/lib/broker-merge";

const base = { assetId: "gare", type: "BUY" as const, date: "2026-03-27", quantity: 100, unitPrice: 8.47, amount: 0 };
const tx = (o: Partial<MergeTx> & { id: string }): MergeTx => ({ ...base, imported: false, ...o });

describe("junção de contas: duplicatas", () => {
  it("pareia 1:1 e marca a cópia manual para exclusão", () => {
    const src = [tx({ id: "t1" }), tx({ id: "t2" }), tx({ id: "t3", type: "DEPOSIT", assetId: null, amount: 10, imported: true })];
    const dst = [tx({ id: "s1", imported: true })];
    const d = findMergeDuplicates(src, dst);
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ deleteId: "t1", preselected: true });
  });

  it("manual no destino e importada na origem: apaga a do destino", () => {
    const d = findMergeDuplicates([tx({ id: "a", imported: true })], [tx({ id: "b", imported: false })]);
    expect(d[0]).toMatchObject({ deleteId: "b", preselected: true });
  });

  it("duas importadas: apaga a da origem, desmarcada", () => {
    const d = findMergeDuplicates([tx({ id: "a", imported: true })], [tx({ id: "b", imported: true })]);
    expect(d[0]).toMatchObject({ deleteId: "a", preselected: false });
  });

  it("preço diferente não é duplicata", () => {
    expect(findMergeDuplicates([tx({ id: "a", unitPrice: 8.48 })], [tx({ id: "b", imported: true })])).toEqual([]);
  });

  it("proventos comparam pelo valor", () => {
    const p = { type: "DIVIDEND" as const, quantity: 0, unitPrice: 0, amount: 12.5 };
    expect(findMergeDuplicates([tx({ id: "a", ...p })], [tx({ id: "b", ...p, imported: true })])).toHaveLength(1);
    expect(findMergeDuplicates([tx({ id: "a", ...p })], [tx({ id: "b", ...p, amount: 12.6 })])).toEqual([]);
  });

  it("eventos e movimentações de saldo são ignorados", () => {
    const dep = { type: "DEPOSIT" as const, assetId: null, amount: 100 };
    expect(findMergeDuplicates([tx({ id: "a", ...dep })], [tx({ id: "b", ...dep })])).toEqual([]);
  });
});

describe("junção de contas: devolução de capital e reembolso", () => {
  for (const type of ["CAPITAL_RETURN", "INCOME_REFUND"] as const) {
    it(`${type} igual por valor é duplicata, com a manual marcada`, () => {
      const src = [tx({ id: "m1", type, quantity: 0, unitPrice: 0, amount: 7.3 })];
      const dst = [tx({ id: "i1", type, quantity: 0, unitPrice: 0, amount: 7.3, imported: true })];
      const d = findMergeDuplicates(src, dst);
      expect(d).toHaveLength(1);
      expect(d[0]).toMatchObject({ deleteId: "m1", preselected: true });
    });
  }
});
