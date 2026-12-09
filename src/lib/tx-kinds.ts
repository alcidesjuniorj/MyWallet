import type { TransactionType } from "@prisma/client";

/** Tipos oferecidos nas abas "Provento" e "Evento" do formulário de operação. */
export const INCOME_FORM_TYPES: TransactionType[] = ["DIVIDEND", "JCP", "FII_INCOME", "INTEREST", "INCOME_REFUND"];
export const EVENT_FORM_TYPES: TransactionType[] = ["SPLIT", "GROUPING", "BONUS", "CAPITAL_RETURN"];

/** Subtipo ao trocar de aba: se o atual não pertence à nova aba, usa o primeiro dela. */
export function subTypeForKind(kind: string, current: TransactionType): TransactionType {
  if (kind === "INCOME") return INCOME_FORM_TYPES.includes(current) ? current : INCOME_FORM_TYPES[0];
  if (kind === "EVENT") return EVENT_FORM_TYPES.includes(current) ? current : EVENT_FORM_TYPES[0];
  return current;
}
