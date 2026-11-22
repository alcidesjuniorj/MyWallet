import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Converte "1.234,56" ou "1234.56" em número decimal como string ("1234.56"). */
export function parseDecimalInput(v: FormDataEntryValue | null | undefined): string {
  if (v === null || v === undefined) return "0";
  let s = String(v).trim().replace(/\s|R\$|US\$|\$/g, "");
  if (!s) return "0";
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  return s;
}

export function toDateInput(d: Date | string = new Date()): string {
  const date = typeof d === "string" ? new Date(d) : d;
  return date.toISOString().slice(0, 10);
}
