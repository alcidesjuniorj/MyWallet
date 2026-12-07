/**
 * Importação do relatório "Negociação" da Área do Investidor da B3.
 * Funções puras (sem banco): leitura das linhas, normalização de ticker e instituição,
 * impressão digital de cada linha, validação de vendas e plano de aportes automáticos.
 */
import { createHash } from "node:crypto";
import type { AssetClass } from "@prisma/client";
import { cashEffect } from "@/lib/finance/cash";
import { D, Decimal, ZERO } from "@/lib/finance/decimal";
import { computePosition } from "@/lib/finance/position";
import type { FinTx } from "@/lib/finance/types";

export const B3_SOURCE = "B3_NEGOCIACAO";

export type B3TradeType = "BUY" | "SELL";

export interface B3Row {
  /** linha na planilha (1 = cabeçalho) */
  line: number;
  /** YYYY-MM-DD */
  date: string;
  type: B3TradeType;
  market: string;
  /** nome da instituição como veio no arquivo */
  institution: string;
  /** instituição normalizada (ex.: "TORO") */
  instKey: string;
  /** código como veio no arquivo (ex.: KLBN4F) */
  rawCode: string;
  /** código normalizado, sem o F do fracionário (ex.: KLBN4) */
  ticker: string;
  fractional: boolean;
  quantity: string;
  price: string;
  value: string;
  /** impressão digital da linha (estável entre exportações) */
  importKey: string;
}

export interface B3ParseError {
  line: number;
  message: string;
}

export class B3FormatError extends Error {}

// ---------------------------------------------------------------------------
// Texto

export const stripAccents = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");

export const headerKey = (s: unknown) =>
  stripAccents(String(s ?? ""))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Localiza a linha de cabeçalho pelo nome das colunas (não pela posição). */
export function findHeader<C extends string>(
  sheet: unknown[][],
  columns: Record<C, string>,
  required: C[],
): { headerIdx: number; colIdx: Partial<Record<C, number>> } | null {
  for (let i = 0; i < Math.min(sheet.length, 15); i++) {
    const keys = (sheet[i] ?? []).map(headerKey);
    const found: Partial<Record<C, number>> = {};
    (Object.keys(columns) as C[]).forEach((c) => {
      const idx = keys.indexOf(columns[c]);
      if (idx >= 0) found[c] = idx;
    });
    if (required.every((c) => found[c] !== undefined)) return { headerIdx: i, colIdx: found };
  }
  return null;
}

const COLUMNS = {
  date: "data do negocio",
  type: "tipo de movimentacao",
  market: "mercado",
  institution: "instituicao",
  code: "codigo de negociacao",
  quantity: "quantidade",
  price: "preco",
  value: "valor",
} as const;
type Col = keyof typeof COLUMNS;
const REQUIRED: Col[] = ["date", "type", "institution", "code", "quantity", "price"];

// ---------------------------------------------------------------------------
// Ticker

/**
 * Remove o sufixo F do mercado fracionário: KLBN4F → KLBN4, TAEE11F → TAEE11.
 * Só atua no formato de código da B3 (4 caracteres + 1 ou 2 dígitos + F).
 */
export function normalizeTicker(code: string): { ticker: string; fractional: boolean } {
  const c = code.trim().toUpperCase();
  const m = /^([A-Z0-9]{4}\d{1,2})F$/.exec(c);
  return m ? { ticker: m[1], fractional: true } : { ticker: c, fractional: false };
}

// ---------------------------------------------------------------------------
// Instituição

/** Corretoras conhecidas → nome no catálogo do sistema. */
const KNOWN_INSTITUTIONS: Array<{ key: string; name: string; re: RegExp }> = [
  { key: "XP", name: "XP Investimentos", re: /^XP\b/ },
  { key: "BTG", name: "BTG Pactual", re: /^BTG\b/ },
  { key: "RICO", name: "Rico", re: /^RICO\b/ },
  { key: "CLEAR", name: "Clear", re: /^CLEAR\b/ },
  { key: "INTER", name: "Inter Invest", re: /^INTER\b/ },
  { key: "NUINVEST", name: "NuInvest", re: /^(NU ?INVEST|EASYNVEST|NU)\b/ },
  { key: "ITAU", name: "Itaú Corretora", re: /^ITAU\b/ },
  { key: "BB", name: "BB Investimentos", re: /^(BB|BRASIL)\b/ },
  { key: "BRADESCO", name: "Bradesco Corretora", re: /^BRADESCO\b/ },
  { key: "GENIAL", name: "Genial Investimentos", re: /^GENIAL\b/ },
  { key: "TORO", name: "Toro Investimentos", re: /^TORO\b/ },
  { key: "AGORA", name: "Ágora Investimentos", re: /^AGORA\b/ },
  { key: "C6", name: "C6 Bank", re: /^C6\b/ },
  { key: "SANTANDER", name: "Santander Corretora", re: /^SANTANDER\b/ },
];

/** Palavras que não identificam a corretora (razão social, tipo societário etc.). */
const INSTITUTION_NOISE = new Set(
  "S A SA LTDA ME CTVM DTVM CCTVM CVM CORRETORA CORRETORAS DE DA DO DOS DAS E TITULOS VALORES MOBILIARIOS CAMBIO BANCO DISTRIBUIDORA SOCIEDADE INVESTIMENTOS INVESTIMENTO GRUPO".split(
    " ",
  ),
);

export interface InstitutionInfo {
  /** chave estável (ex.: "TORO") */
  key: string;
  /** nome da corretora no catálogo (ex.: "Toro Investimentos") */
  name: string;
  /** corretora reconhecida (vai para o catálogo global) */
  known: boolean;
}

/** "TORO CTVM SA", "TORO CTVM LTDA" e "TORO CORRETORA DE TITULOS..." → TORO / Toro Investimentos. */
export function institutionInfo(raw: string): InstitutionInfo {
  const upper = stripAccents(raw).toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
  const words = upper.split(" ").filter((w) => w && !INSTITUTION_NOISE.has(w));
  const cleaned = words.join(" ") || upper;
  const hit = KNOWN_INSTITUTIONS.find((k) => k.re.test(cleaned));
  if (hit) return { key: hit.key, name: hit.name, known: true };
  const name = cleaned
    .toLowerCase()
    .replace(/\b[a-z]/g, (c) => c.toUpperCase())
    .slice(0, 60);
  return { key: cleaned, name: name || raw.trim(), known: false };
}

// ---------------------------------------------------------------------------
// Valores

export function parseDate(v: unknown): string | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  if (typeof v === "number" && v > 20000 && v < 80000) {
    // número de série do Excel (dias desde 1899-12-30)
    return new Date(Date.UTC(1899, 11, 30) + v * 86_400_000).toISOString().slice(0, 10);
  }
  const s = String(v ?? "").trim();
  let m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) {
    const [, dd, mm, yyyy] = m;
    const d = new Date(Date.UTC(+yyyy, +mm - 1, +dd));
    if (d.getUTCDate() !== +dd || d.getUTCMonth() !== +mm - 1) return null;
    return d.toISOString().slice(0, 10);
  }
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

export function parseNumber(v: unknown): Decimal | null {
  if (typeof v === "number") return Number.isFinite(v) ? D(v) : null;
  let s = String(v ?? "")
    .replace(/R\$|\s/g, "")
    .trim();
  if (!s || s === "-") return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ""); // "1.200" = mil e duzentos
  try {
    return D(s);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Leitura

export function computeImportKey(parts: Array<string | number>, prefix = "b3"): string {
  return `${prefix}:` + createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 32);
}

/** É o relatório "Negociação"? */
export function isB3Negociacao(sheet: unknown[][]): boolean {
  return findHeader(sheet, COLUMNS, REQUIRED) !== null;
}

/** Lê as linhas da planilha "Negociação" (matriz de células, primeira aba). */
export function parseB3Negociacao(sheet: unknown[][]): { rows: B3Row[]; errors: B3ParseError[] } {
  const header = findHeader(sheet, COLUMNS, REQUIRED);
  if (!header)
    throw new B3FormatError(
      "Arquivo não reconhecido. Use o relatório \"Negociação\" da Área do Investidor da B3 (colunas Data do Negócio, Tipo de Movimentação, Instituição, Código de Negociação, Quantidade e Preço).",
    );
  const { headerIdx, colIdx } = header;

  const rows: B3Row[] = [];
  const errors: B3ParseError[] = [];
  const seen = new Map<string, number>();

  for (let i = headerIdx + 1; i < sheet.length; i++) {
    const r = sheet[i] ?? [];
    const line = i + 1;
    const cell = (c: Col) => (colIdx[c] === undefined ? null : r[colIdx[c]!]);
    if (r.every((v) => v === null || v === undefined || String(v).trim() === "")) continue;

    const date = parseDate(cell("date"));
    const typeTxt = headerKey(cell("type"));
    const type: B3TradeType | null = typeTxt.startsWith("compra") ? "BUY" : typeTxt.startsWith("venda") ? "SELL" : null;
    const rawCode = String(cell("code") ?? "").trim().toUpperCase();
    const institution = String(cell("institution") ?? "").trim();
    const qty = parseNumber(cell("quantity"));
    const price = parseNumber(cell("price"));
    const valueCell = parseNumber(cell("value"));

    const problems: string[] = [];
    if (!date) problems.push("data inválida");
    if (!type) problems.push(`tipo "${String(cell("type") ?? "")}" não suportado (apenas Compra/Venda)`);
    if (!rawCode) problems.push("código de negociação vazio");
    if (!institution) problems.push("instituição vazia");
    if (!qty || !qty.gt(0)) problems.push("quantidade inválida");
    if (!price || !price.gt(0)) problems.push("preço inválido");
    if (problems.length) {
      errors.push({ line, message: problems.join("; ") });
      continue;
    }

    const { ticker, fractional } = normalizeTicker(rawCode);
    const inst = institutionInfo(institution);
    const quantity = qty!.toString();
    const unit = price!.toString();
    const value = (valueCell ?? qty!.mul(price!)).toDecimalPlaces(2).toString();

    // linhas idênticas no mesmo arquivo recebem um ordinal (1ª, 2ª...)
    const base = [date!, type!, rawCode, inst.key, quantity, unit].join("|");
    const ordinal = (seen.get(base) ?? 0) + 1;
    seen.set(base, ordinal);

    rows.push({
      line,
      date: date!,
      type: type!,
      market: String(cell("market") ?? "").trim(),
      institution,
      instKey: inst.key,
      rawCode,
      ticker,
      fractional: fractional || /fracion/i.test(String(cell("market") ?? "")),
      quantity,
      price: unit,
      value,
      importKey: computeImportKey([base, ordinal]),
    });
  }
  return { rows, errors };
}

// ---------------------------------------------------------------------------
// Classe do ativo

/** Units negociadas com final 11 que são ações (não FII). */
const KNOWN_UNITS = new Set(
  "ALUP11 BPAC11 BRBI11 CPLE11 ENGI11 IGTI11 KLBN11 SANB11 SAPR11 TAEE11 TIET11 AESB11 BIDI11 ITSA11 RNEW11 SULA11 STBP11 PPLA11".split(" "),
);

/** Sugere a classe de um ativo da B3 a partir do código e (se houver) dos dados do Yahoo. */
export function guessAssetClass(ticker: string, info?: { name?: string; quoteType?: string } | null): AssetClass {
  if (info?.quoteType === "ETF") return "ETF_BR";
  if (/(32|33|34|35|39)$/.test(ticker)) return "BDR";
  if (/11$/.test(ticker)) {
    if (KNOWN_UNITS.has(ticker)) return "STOCK_BR";
    if (info?.name && /\b(ETF|INDICE|ÍNDICE|INDEX)\b/i.test(info.name)) return "ETF_BR";
    return "FII";
  }
  return "STOCK_BR";
}

// ---------------------------------------------------------------------------
// Simulação: vendas e saldo

export interface SimTx extends FinTx {
  /** índice da linha importada (ausente = operação que já existe no banco) */
  ref?: number;
}

/**
 * Ordena para simulação: por data; no mesmo dia, operações existentes primeiro,
 * depois compras importadas e por fim vendas importadas.
 */
function simOrder(txs: SimTx[]): SimTx[] {
  const rank = (t: SimTx) => (t.ref === undefined ? 0 : t.type === "SELL" ? 2 : 1);
  return txs
    .map((t, i) => ({ t, i }))
    .sort((a, b) => a.t.date.getTime() - b.t.date.getTime() || rank(a.t) - rank(b.t) || a.i - b.i)
    .map((x) => x.t);
}

/**
 * Valida as vendas importadas contra a quantidade disponível na mesma conta, na data.
 * Retorna as vendas inválidas (ref → quantidade disponível). Vendas inválidas não
 * entram no cálculo das seguintes.
 */
export function findInvalidSells(txs: SimTx[]): Map<number, Decimal> {
  const invalid = new Map<number, Decimal>();
  const groups = new Map<string, SimTx[]>();
  for (const t of txs) {
    if (!t.assetId) continue;
    const k = `${t.brokerAccountId}|${t.assetId}`;
    groups.set(k, [...(groups.get(k) ?? []), t]);
  }
  for (const list of groups.values()) {
    const ordered = simOrder(list);
    const accepted: SimTx[] = [];
    for (const t of ordered) {
      if (t.ref !== undefined && t.type === "SELL") {
        const available = computePosition(accepted).quantity;
        if (D(t.quantity).gt(available.add("1e-9"))) {
          invalid.set(t.ref, available);
          continue;
        }
      }
      accepted.push(t);
    }
  }
  return invalid;
}

export interface PlannedDeposit {
  brokerAccountId: string;
  /** YYYY-MM-DD */
  date: string;
  amount: string;
}

/**
 * Aportes automáticos: percorre o caixa (BRL) de cada conta dia a dia e, nos dias com
 * operações importadas em que o saldo ficaria negativo, cria um depósito que o zera.
 */
export function planAutoDeposits(txs: SimTx[]): PlannedDeposit[] {
  const out: PlannedDeposit[] = [];
  const byAccount = new Map<string, SimTx[]>();
  for (const t of txs) {
    if ((t.currency ?? "BRL") !== "BRL") continue;
    byAccount.set(t.brokerAccountId, [...(byAccount.get(t.brokerAccountId) ?? []), t]);
  }
  for (const [accountId, list] of byAccount) {
    const ordered = simOrder(list);
    let balance: Decimal = ZERO;
    let i = 0;
    while (i < ordered.length) {
      const day = ordered[i].date.getTime();
      let hasNew = false;
      while (i < ordered.length && ordered[i].date.getTime() === day) {
        balance = balance.add(cashEffect(ordered[i]));
        if (ordered[i].ref !== undefined) hasNew = true;
        i++;
      }
      if (hasNew && balance.lt(0)) {
        const amount = balance.neg().toDecimalPlaces(2, Decimal.ROUND_UP);
        out.push({ brokerAccountId: accountId, date: new Date(day).toISOString().slice(0, 10), amount: amount.toString() });
        balance = balance.add(amount);
      }
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
