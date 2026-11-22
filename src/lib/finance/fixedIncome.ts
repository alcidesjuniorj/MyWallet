import { D, Decimal } from "./decimal";

export type RateIndexKind = "PRE" | "CDI" | "SELIC" | "IPCA";

export interface IndexPoint {
  date: Date;
  /** CDI/SELIC: % ao dia | IPCA: % no mês */
  value: Decimal | number | string;
}

const DAY = 86_400_000;
const utcDay = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());

/** Dias úteis (seg-sex) no intervalo (start, end]. Feriados não são considerados. */
export function businessDaysBetween(start: Date, end: Date): number {
  let count = 0;
  for (let t = utcDay(start) + DAY; t <= utcDay(end); t += DAY) {
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6) count++;
  }
  return count;
}

export interface FixedIncomeParams {
  principal: Decimal | number;
  start: Date;
  asOf: Date;
  index: RateIndexKind;
  /** PRE: % a.a. | CDI/SELIC: % do índice | IPCA: spread % a.a. */
  rate: Decimal | number;
  maturity?: Date | null;
  /** série do índice ordenada por data */
  series?: IndexPoint[];
  /** taxa anual (%) usada quando a série não cobre o período */
  fallbackAnnual?: number;
}

/** Fator de correção acumulado de um título de renda fixa (marcação na curva). */
export function fixedIncomeFactor(p: Omit<FixedIncomeParams, "principal">): Decimal {
  const end = p.maturity && p.maturity < p.asOf ? p.maturity : p.asOf;
  if (end <= p.start) return new Decimal(1);
  const rate = D(p.rate);
  const bd = businessDaysBetween(p.start, end);

  if (p.index === "PRE") {
    return rate.div(100).add(1).pow(new Decimal(bd).div(252));
  }

  if (p.index === "CDI" || p.index === "SELIC") {
    const pct = rate.div(100);
    const byDay = new Map<number, Decimal>();
    for (const s of p.series ?? []) byDay.set(utcDay(s.date), D(s.value));
    const fallbackDaily = new Decimal(p.fallbackAnnual ?? 0)
      .div(100)
      .add(1)
      .pow(new Decimal(1).div(252))
      .sub(1)
      .mul(100);
    let last: Decimal | null = null;
    let factor = new Decimal(1);
    for (let t = utcDay(p.start) + DAY; t <= utcDay(end); t += DAY) {
      const wd = new Date(t).getUTCDay();
      if (wd === 0 || wd === 6) continue;
      const known = byDay.get(t);
      if (known) last = known;
      const daily = known ?? last ?? fallbackDaily;
      factor = factor.mul(daily.div(100).mul(pct).add(1));
    }
    return factor;
  }

  // IPCA + spread: IPCA mensal composto nos meses completos + spread pro-rata em dias úteis
  let ipca = new Decimal(1);
  const startMonth = p.start.getUTCFullYear() * 12 + p.start.getUTCMonth();
  const endMonth = end.getUTCFullYear() * 12 + end.getUTCMonth();
  const monthly = new Map<number, Decimal>();
  for (const s of p.series ?? []) monthly.set(s.date.getUTCFullYear() * 12 + s.date.getUTCMonth(), D(s.value));
  const fallbackMonthly = new Decimal(p.fallbackAnnual ?? 0)
    .div(100)
    .add(1)
    .pow(new Decimal(1).div(12))
    .sub(1)
    .mul(100);
  for (let m = startMonth; m < endMonth; m++) {
    const v = monthly.get(m) ?? fallbackMonthly;
    ipca = ipca.mul(v.div(100).add(1));
  }
  const spread = rate.div(100).add(1).pow(new Decimal(bd).div(252));
  return ipca.mul(spread);
}

export function fixedIncomeValue(p: FixedIncomeParams): Decimal {
  return D(p.principal).mul(fixedIncomeFactor(p));
}
