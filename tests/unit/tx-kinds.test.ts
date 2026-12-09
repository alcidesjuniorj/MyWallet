import { describe, expect, it } from "vitest";
import { EVENT_FORM_TYPES, INCOME_FORM_TYPES, subTypeForKind } from "@/lib/tx-kinds";

describe("formulário: tipo ao trocar de aba", () => {
  it("aba Evento com tipo de provento volta ao primeiro evento", () => {
    expect(subTypeForKind("EVENT", "DIVIDEND")).toBe(EVENT_FORM_TYPES[0]);
  });
  it("aba Provento com tipo de evento volta ao primeiro provento", () => {
    expect(subTypeForKind("INCOME", "CAPITAL_RETURN")).toBe(INCOME_FORM_TYPES[0]);
  });
  it("mantém o tipo quando ele pertence à aba", () => {
    expect(subTypeForKind("EVENT", "CAPITAL_RETURN")).toBe("CAPITAL_RETURN");
    expect(subTypeForKind("INCOME", "INCOME_REFUND")).toBe("INCOME_REFUND");
    expect(subTypeForKind("BUY", "JCP")).toBe("JCP");
  });
});
