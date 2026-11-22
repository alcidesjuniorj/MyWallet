type N = number | string | { toString(): string } | null | undefined;

const num = (v: N) => (v === null || v === undefined ? 0 : Number(v.toString()));

const currencyFmt = new Map<string, Intl.NumberFormat>();

export function money(v: N, currency: string = "BRL", opts: { compact?: boolean } = {}) {
  const key = `${currency}-${opts.compact ? "c" : "f"}`;
  let f = currencyFmt.get(key);
  if (!f) {
    f = new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency,
      notation: opts.compact ? "compact" : "standard",
      maximumFractionDigits: opts.compact ? 1 : 2,
      minimumFractionDigits: opts.compact ? 0 : 2,
    });
    currencyFmt.set(key, f);
  }
  return f.format(num(v));
}

/** Preço unitário: até 8 casas para cripto/ativos de baixo valor. */
export function price(v: N, currency: string = "BRL") {
  const n = num(v);
  const digits = Math.abs(n) < 1 && n !== 0 ? 6 : 2;
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: digits,
  }).format(n);
}

export function quantity(v: N) {
  return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 8 }).format(num(v));
}

export function percent(v: N, opts: { sign?: boolean; digits?: number } = {}) {
  const n = num(v);
  const s = new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: opts.digits ?? 2,
    maximumFractionDigits: opts.digits ?? 2,
  }).format(n);
  return `${opts.sign && n > 0 ? "+" : ""}${s}%`;
}

export function signedMoney(v: N, currency = "BRL") {
  const n = num(v);
  return `${n > 0 ? "+" : ""}${money(n, currency)}`;
}

export function date(v: Date | string) {
  const d = typeof v === "string" ? new Date(v) : v;
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" }).format(d);
}

export function dateTime(v: Date | string) {
  const d = typeof v === "string" ? new Date(v) : v;
  return new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(d);
}

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
/** "2025-03" → "mar/25" */
export function monthLabel(key: string) {
  const [y, m] = key.split("-");
  return `${MONTHS[Number(m) - 1]}/${y.slice(2)}`;
}

export function toneOf(v: N): "pos" | "neg" | "neutral" {
  const n = num(v);
  if (n > 0.000001) return "pos";
  if (n < -0.000001) return "neg";
  return "neutral";
}
