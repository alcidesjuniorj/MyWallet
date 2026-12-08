import { describe, expect, it } from "vitest";
import { cnpjField, formatCnpj, isValidCnpj, onlyDigits } from "@/lib/cnpj";

describe("CNPJ", () => {
  it("valida os dígitos verificadores, com ou sem máscara", () => {
    expect(isValidCnpj("33.000.167/0001-01")).toBe(true); // Petrobras
    expect(isValidCnpj("33000167000101")).toBe(true);
    expect(isValidCnpj("33.000.167/0001-02")).toBe(false); // dígito errado
    expect(isValidCnpj("11111111111111")).toBe(false); // todos iguais
    expect(isValidCnpj("123")).toBe(false);
  });

  it("formata 14 dígitos e tolera vazio", () => {
    expect(onlyDigits("33.000.167/0001-01")).toBe("33000167000101");
    expect(formatCnpj("33000167000101")).toBe("33.000.167/0001-01");
    expect(formatCnpj(null)).toBe("");
    expect(formatCnpj("123")).toBe("123");
  });

  it("campo de formulário: vazio vira null, válido vira dígitos, inválido é recusado", () => {
    expect(cnpjField.parse("")).toBeNull();
    expect(cnpjField.parse(undefined)).toBeNull();
    expect(cnpjField.parse("33.000.167/0001-01")).toBe("33000167000101");
    const bad = cnpjField.safeParse("33.000.167/0001-02");
    expect(bad.success).toBe(false);
    if (!bad.success) expect(bad.error.issues[0].message).toBe("CNPJ inválido");
  });
});
