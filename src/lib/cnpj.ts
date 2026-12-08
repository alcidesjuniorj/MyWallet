import { z } from "zod";

/** CNPJ: guardado só com os 14 dígitos, exibido como 00.000.000/0000-00. */

export const onlyDigits = (v: string) => v.replace(/\D/g, "");

function checkDigit(digits: string, weights: number[]) {
  const sum = weights.reduce((acc, w, i) => acc + Number(digits[i]) * w, 0);
  const r = sum % 11;
  return r < 2 ? 0 : 11 - r;
}

export function isValidCnpj(v: string): boolean {
  const d = onlyDigits(v);
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  const d1 = checkDigit(d, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = checkDigit(d, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return d1 === Number(d[12]) && d2 === Number(d[13]);
}

export function formatCnpj(digits: string | null | undefined): string {
  if (!digits) return "";
  const d = onlyDigits(digits);
  if (d.length !== 14) return digits;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

/** Campo opcional de formulário: vazio → null; válido → só dígitos. */
export const cnpjField = z
  .string()
  .optional()
  .transform((v) => (v ? onlyDigits(v) : ""))
  .refine((d) => d === "" || isValidCnpj(d), { message: "CNPJ inválido" })
  .transform((d) => d || null);
