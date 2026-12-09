/**
 * Importação do relatório "Proventos Recebidos" da Área do Investidor da B3.
 * Funções puras (sem banco).
 */
import type { AssetClass } from "@prisma/client";
import { D } from "@/lib/finance/decimal";
import { computePosition, sortTxs } from "@/lib/finance/position";
import type { FinTx } from "@/lib/finance/types";
import type { IncomeTxType } from "./types";
import {
  B3FormatError,
  computeImportKey,
  findHeader,
  headerKey,
  institutionInfo,
  isB3Negociacao,
  normalizeTicker,
  parseDate,
  parseNumber,
  type B3ParseError,
} from "./b3";

export const B3_PROVENTOS_SOURCE = "B3_PROVENTOS";

export type B3ReportKind = "negociacao" | "proventos";

/**
 * DIVIDEND, JCP, INCOME (rendimento: FII_INCOME ou DIVIDEND conforme a classe),
 * REFUND (provento repassado pelo tomador no aluguel), CAPITAL_RETURN (amortização/restituição de capital)
 * ou não suportado.
 */
export type B3IncomeKind = "DIVIDEND" | "JCP" | "INCOME" | "REFUND" | "CAPITAL_RETURN" | "UNSUPPORTED";

export interface B3IncomeRow {
  line: number;
  /** YYYY-MM-DD (data de pagamento) */
  date: string;
  /** tipo de evento como veio no arquivo */
  eventRaw: string;
  kind: B3IncomeKind;
  institution: string;
  instKey: string;
  rawCode: string;
  ticker: string;
  /** nome do produto no arquivo (ex.: TRANSMISSORA ALIANCA DE ENERGIA ELETRICA S/A) */
  productName: string;
  quantity: string;
  unitPrice: string;
  /** valor líquido (JCP já sem o IR retido) */
  netValue: string;
  importKey: string;
}

const COLUMNS = {
  product: "produto",
  date: "pagamento",
  event: "tipo de evento",
  institution: "instituicao",
  quantity: "quantidade",
  unitPrice: "preco unitario",
  net: "valor liquido",
} as const;
type Col = keyof typeof COLUMNS;
const REQUIRED: Col[] = ["product", "date", "event", "institution", "net"];

export function isB3Proventos(sheet: unknown[][]): boolean {
  return findHeader(sheet, COLUMNS, REQUIRED) !== null;
}

/** Identifica o relatório da B3 pelo cabeçalho. */
export function detectB3Report(sheet: unknown[][]): B3ReportKind | null {
  if (isB3Negociacao(sheet)) return "negociacao";
  if (isB3Proventos(sheet)) return "proventos";
  return null;
}

/** "TAEE4 - TRANSMISSORA ALIANCA..." → código TAEE4 + nome. */
export function splitProduct(product: string): { code: string; name: string } {
  const s = product.trim();
  const idx = s.indexOf(" - ");
  if (idx < 0) {
    const [code, ...rest] = s.split(/\s+/);
    return { code: (code ?? "").toUpperCase(), name: rest.join(" ").trim() };
  }
  return { code: s.slice(0, idx).trim().toUpperCase(), name: s.slice(idx + 3).trim() };
}

export function incomeKindOf(eventRaw: string): B3IncomeKind {
  const k = headerKey(eventRaw);
  if (k.startsWith("dividendo")) return "DIVIDEND";
  if (k.includes("juros sobre capital")) return "JCP";
  if (k.startsWith("rendimento")) return "INCOME";
  if (k.startsWith("reembolso")) return "REFUND";
  if (k.startsWith("amortizacao") || k.includes("restituicao de capital")) return "CAPITAL_RETURN";
  return "UNSUPPORTED";
}

/** Tipo de lançamento do sistema; "Rendimento" depende da classe do ativo. */
export function incomeTxType(kind: B3IncomeKind, assetClass: AssetClass): IncomeTxType | null {
  if (kind === "DIVIDEND") return "DIVIDEND";
  if (kind === "JCP") return "JCP";
  if (kind === "INCOME") return assetClass === "FII" ? "FII_INCOME" : "DIVIDEND";
  if (kind === "REFUND") return "INCOME_REFUND";
  // renda fixa: o preço é calculado pelo principal comprado e não desconta amortizações
  if (kind === "CAPITAL_RETURN") return assetClass === "FIXED_INCOME" ? null : "CAPITAL_RETURN";
  return null;
}

/** Lê as linhas da planilha "Proventos Recebidos". */
export function parseB3Proventos(sheet: unknown[][]): { rows: B3IncomeRow[]; errors: B3ParseError[] } {
  const header = findHeader(sheet, COLUMNS, REQUIRED);
  if (!header)
    throw new B3FormatError(
      "Arquivo não reconhecido. Use o relatório \"Proventos Recebidos\" da Área do Investidor da B3 (colunas Produto, Pagamento, Tipo de Evento, Instituição e Valor líquido).",
    );
  const { headerIdx, colIdx } = header;

  const rows: B3IncomeRow[] = [];
  const errors: B3ParseError[] = [];
  const seen = new Map<string, number>();

  for (let i = headerIdx + 1; i < sheet.length; i++) {
    const r = sheet[i] ?? [];
    const line = i + 1;
    const cell = (c: Col) => (colIdx[c] === undefined ? null : r[colIdx[c]!]);
    const product = String(cell("product") ?? "").trim();
    const rawDate = cell("date");
    // rodapé ("Total" e a soma) e linhas vazias: sem produto e sem data
    if (!product && (rawDate === null || rawDate === undefined || String(rawDate).trim() === "")) continue;

    const date = parseDate(rawDate);
    const eventRaw = String(cell("event") ?? "").trim();
    const institution = String(cell("institution") ?? "").trim();
    const { code, name } = splitProduct(product);
    const qty = parseNumber(cell("quantity"));
    const unit = parseNumber(cell("unitPrice"));
    const net = parseNumber(cell("net"));
    const kind = incomeKindOf(eventRaw);

    const problems: string[] = [];
    if (!product || !code) problems.push("produto vazio");
    if (!date) problems.push("data de pagamento inválida");
    if (!eventRaw) problems.push("tipo de evento vazio");
    if (!institution) problems.push("instituição vazia");
    if (!net || (kind !== "UNSUPPORTED" && !net.gt(0))) problems.push("valor líquido inválido");
    if (problems.length) {
      errors.push({ line, message: problems.join("; ") });
      continue;
    }

    const { ticker } = normalizeTicker(code);
    const inst = institutionInfo(institution);
    const quantity = (qty ?? D(0)).toString();
    const netValue = net!.toDecimalPlaces(2).toString();

    const base = [date!, headerKey(eventRaw), ticker, inst.key, quantity, netValue].join("|");
    const ordinal = (seen.get(base) ?? 0) + 1;
    seen.set(base, ordinal);

    rows.push({
      line,
      date: date!,
      eventRaw,
      kind,
      institution,
      instKey: inst.key,
      rawCode: code,
      ticker,
      productName: name || ticker,
      quantity,
      unitPrice: (unit ?? D(0)).toString(),
      netValue,
      importKey: computeImportKey([base, ordinal], "b3p"),
    });
  }
  return { rows, errors };
}

/**
 * Confere a quantidade informada pela B3 com a posição calculada.
 * A data-com é anterior ao pagamento (e o arquivo só traz o pagamento), então a quantidade
 * é aceita se a posição teve esse valor em algum momento da janela anterior ao pagamento.
 * Retorna null quando confere, ou a posição na data de pagamento quando não confere.
 */
export function checkIncomeQuantity(
  txs: FinTx[],
  paymentDate: string,
  quantity: string,
  windowDays = 180,
): { ok: true } | { ok: false; positionAtPayment: number; hasPosition: boolean } {
  const pay = new Date(`${paymentDate}T00:00:00.000Z`).getTime();
  const start = pay - windowDays * 86_400_000;
  const ordered = sortTxs(txs).filter((t) => t.date.getTime() <= pay);
  const target = D(quantity);

  const before = ordered.filter((t) => t.date.getTime() < start);
  const seen = [computePosition(before).quantity];
  const acc = [...before];
  for (const t of ordered.filter((x) => x.date.getTime() >= start)) {
    acc.push(t);
    seen.push(computePosition(acc).quantity);
  }
  // sem quantidade no arquivo não há o que conferir
  if (!target.gt(0) || seen.some((q) => q.eq(target))) return { ok: true };
  const atPay = seen[seen.length - 1];
  return { ok: false, positionAtPayment: atPay.toNumber(), hasPosition: seen.some((q) => q.gt(0)) };
}
