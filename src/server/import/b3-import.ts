import "server-only";
import { prisma } from "@/lib/db";
import { D } from "@/lib/finance/decimal";
import { quantity as fmtQty } from "@/lib/format";
import {
  B3_SOURCE,
  B3FormatError,
  findInvalidSells,
  parseB3Negociacao,
  planAutoDeposits,
  type B3Row,
  type InstitutionInfo,
  type PlannedDeposit,
  type SimTx,
} from "@/lib/import/b3";
import type { ImportOverrides, ImportPreview, ImportPreviewAsset, ImportResult, ImportRowStatus } from "@/lib/import/types";
import { toFin } from "@/server/queries/portfolio-view";
import {
  brDate,
  emptyCounts,
  existingImportKeys,
  ImportError,
  joinFileNames,
  loadImportContext,
  persistAccounts,
  persistAssets,
  resolveAssets,
  resolveBrokers,
  toDate,
  type SheetFile,
} from "./shared";

type Row = B3Row & { file: string; id: string };

interface Analysis {
  preview: ImportPreview;
  rows: Row[];
  status: ImportRowStatus[];
  institutions: Map<string, InstitutionInfo>;
  existingAssets: Map<string, string>;
  deposits: PlannedDeposit[];
}

function parseAll(sheets: SheetFile[]) {
  const rows: Row[] = [];
  const parseErrors: ImportPreview["parseErrors"] = [];
  sheets.forEach((s, fi) => {
    let parsed: ReturnType<typeof parseB3Negociacao>;
    try {
      parsed = parseB3Negociacao(s.sheet);
    } catch (e) {
      if (e instanceof B3FormatError) throw new ImportError(`${s.name}: ${e.message}`);
      throw e;
    }
    rows.push(...parsed.rows.map((r) => ({ ...r, file: s.name, id: `${fi}:${r.line}` })));
    parseErrors.push(...parsed.errors.map((e) => ({ ...e, file: s.name })));
  });
  return { rows, parseErrors };
}

/** Relatório "Negociação": analisa sem gravar (novo, já importado, duplicado ou inválido). */
export async function analyzeNegociacao(
  userId: string,
  sheets: SheetFile[],
  portfolioId: string,
  overrides: ImportOverrides = {},
): Promise<Analysis> {
  const ctx = await loadImportContext(userId, portfolioId);
  const { rows, parseErrors } = parseAll(sheets);
  if (!rows.length && !parseErrors.length) throw new ImportError("O arquivo não tem negociações.");

  const { brokers, institutions, accountOf } = resolveBrokers(rows, ctx, overrides);
  const tickers = [...new Set(rows.map((r) => r.ticker))];
  const assetsInfo = await resolveAssets(userId, tickers, overrides);
  const { assetOf } = assetsInfo;

  // ---- Situação de cada linha
  const status: ImportRowStatus[] = rows.map(() => "new");
  const messages: (string | undefined)[] = rows.map(() => undefined);
  const alreadyKeys = await existingImportKeys(portfolioId, rows.map((r) => r.importKey));

  const realAccountIds = [...new Set([...accountOf.values()].filter((id) => !id.startsWith("new:")))];
  const existingTxs = await prisma.transaction.findMany({
    where: { portfolioId, brokerAccountId: { in: realAccountIds } },
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
  });

  // lançamentos manuais iguais (mesma conta, ativo, tipo, data, quantidade e preço)
  const sig = (acc: string, asset: string, type: string, date: string, q: unknown, p: unknown) =>
    [acc, asset, type, date, D(q as string).toString(), D(p as string).toString()].join("|");
  const manual = new Map<string, number>();
  for (const t of existingTxs) {
    if (t.importKey || !t.assetId || (t.type !== "BUY" && t.type !== "SELL")) continue;
    const k = sig(t.brokerAccountId, t.assetId, t.type, t.date.toISOString().slice(0, 10), t.quantity, t.unitPrice);
    manual.set(k, (manual.get(k) ?? 0) + 1);
  }

  const inUpload = new Set<string>();
  rows.forEach((r, i) => {
    if (alreadyKeys.has(r.importKey)) {
      status[i] = "imported";
      messages[i] = "Já importada anteriormente nesta carteira";
      return;
    }
    if (inUpload.has(r.importKey)) {
      status[i] = "duplicate";
      messages[i] = "Linha repetida em outro arquivo enviado";
      return;
    }
    inUpload.add(r.importKey);
    const k = sig(accountOf.get(r.instKey)!, assetOf(r.ticker), r.type, r.date, r.quantity, r.price);
    const n = manual.get(k) ?? 0;
    if (n > 0) {
      manual.set(k, n - 1);
      status[i] = "duplicate";
      messages[i] = "Já existe um lançamento manual igual (mesma data, conta, quantidade e preço)";
    }
  });

  // ---- Vendas: quantidade disponível na conta, na data
  const sim: SimTx[] = existingTxs.map(toFin);
  rows.forEach((r, i) => {
    if (status[i] !== "new") return;
    sim.push({
      id: `row-${i}`,
      ref: i,
      date: toDate(r.date),
      type: r.type,
      brokerAccountId: accountOf.get(r.instKey)!,
      assetId: assetOf(r.ticker),
      currency: "BRL",
      quantity: r.quantity,
      unitPrice: r.price,
      amount: 0,
      fees: 0,
      taxes: 0,
      ratio: null,
      fxRate: 1,
    });
  });
  const invalid = findInvalidSells(sim);
  for (const [ref, available] of invalid) {
    const r = rows[ref];
    const b = brokers.find((x) => x.key === r.instKey)!;
    status[ref] = "error";
    messages[ref] = `Venda de ${fmtQty(Number(r.quantity))} maior que o disponível na ${ctx.accountName(b.accountId) ?? b.name} em ${brDate(r.date)}: ${fmtQty(available.toNumber())}`;
  }

  // ---- Aportes automáticos (somente onde o saldo ficaria negativo)
  const deposits = planAutoDeposits(sim.filter((t) => t.ref === undefined || !invalid.has(t.ref)));
  const keyOfAccount = new Map([...accountOf].map(([k, id]) => [id, k]));

  // ---- Resumo dos ativos
  const assets: ImportPreviewAsset[] = tickers.map((ticker) => {
    const mine = rows.map((r, i) => ({ r, i })).filter(({ r }) => r.ticker === ticker);
    const net = mine
      .filter(({ i }) => status[i] === "new")
      .reduce((acc, { r }) => (r.type === "BUY" ? acc.add(r.quantity) : acc.sub(r.quantity)), D(0));
    return {
      ticker,
      rawCodes: [...new Set(mine.map(({ r }) => r.rawCode))],
      rows: mine.length,
      ...assetsInfo.describe(ticker),
      netQuantity: net.toNumber(),
      incomeTotal: 0,
    };
  });

  const counts = emptyCounts();
  counts.total = rows.length;
  counts.buys = rows.filter((r) => r.type === "BUY").length;
  counts.sells = rows.filter((r) => r.type === "SELL").length;
  status.forEach((s) => counts[s]++);
  counts.parseErrors = parseErrors.length;
  const dates = rows.map((r) => r.date).sort();
  const sum = (t: "BUY" | "SELL") => rows.reduce((acc, r) => (r.type === t ? acc.add(r.value) : acc), D(0)).toNumber();

  const preview: ImportPreview = {
    kind: "negociacao",
    fileNames: sheets.map((s) => s.name),
    portfolioId,
    period: dates.length ? { from: dates[0], to: dates[dates.length - 1] } : null,
    counts,
    totalValue: { buys: sum("BUY"), sells: sum("SELL") },
    incomeByType: { DIVIDEND: 0, JCP: 0, FII_INCOME: 0, INCOME_REFUND: 0, CAPITAL_RETURN: 0 },
    brokers,
    assets: assets.sort((a, b) => Number(a.exists) - Number(b.exists) || a.ticker.localeCompare(b.ticker)),
    rows: rows
      .map((r, i) => ({
        id: r.id,
        file: r.file,
        line: r.line,
        date: r.date,
        type: r.type,
        rawCode: r.rawCode,
        ticker: r.ticker,
        fractional: r.fractional,
        instKey: r.instKey,
        quantity: Number(r.quantity),
        price: Number(r.price),
        value: Number(r.value),
        status: status[i],
        message: messages[i],
      }))
      .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id)),
    parseErrors,
    deposits: deposits.map((d) => ({ brokerKey: keyOfAccount.get(d.brokerAccountId)!, date: d.date, amount: Number(d.amount) })),
    accounts: ctx.accountsForSelect,
  };

  return { preview, rows, status, institutions, existingAssets: assetsInfo.existingAssets, deposits };
}

/** Grava a importação de negociações (tudo ou nada). */
export async function commitNegociacao(
  userId: string,
  sheets: SheetFile[],
  portfolioId: string,
  overrides: ImportOverrides = {},
): Promise<ImportResult> {
  const a = await analyzeNegociacao(userId, sheets, portfolioId, overrides);
  const newIdx = a.status.flatMap((s, i) => (s === "new" ? [i] : []));
  if (!newIdx.length) throw new ImportError("Nenhuma operação nova para importar: todas já estão na carteira ou têm erro.");

  return prisma.$transaction(
    async (tx) => {
      const neededKeys = new Set(newIdx.map((i) => a.rows[i].instKey));
      const { accountMap, accountsCreated } = await persistAccounts(tx, userId, a.preview.brokers, a.institutions, neededKeys);
      const { assetMap, createdAssetIds } = await persistAssets(
        tx,
        userId,
        a.preview.assets,
        a.existingAssets,
        new Set(newIdx.map((i) => a.rows[i].ticker)),
      );

      const batch = await tx.importBatch.create({
        data: {
          userId,
          portfolioId,
          source: B3_SOURCE,
          fileName: joinFileNames(a.preview.fileNames),
          rowsInFile: a.rows.length,
          imported: 0,
          skipped: 0,
          depositsCreated: 0,
          createdAssetIds,
        },
      });

      // ordem cronológica, compras antes de vendas no mesmo dia
      const ordered = [...newIdx].sort((x, y) => {
        const rx = a.rows[x];
        const ry = a.rows[y];
        return rx.date.localeCompare(ry.date) || (rx.type === ry.type ? 0 : rx.type === "BUY" ? -1 : 1) || y - x;
      });
      const base = Date.now();
      const { count: imported } = await tx.transaction.createMany({
        data: ordered.map((i, n) => {
          const r = a.rows[i];
          return {
            portfolioId,
            brokerAccountId: accountMap.get(r.instKey)!,
            assetId: assetMap.get(r.ticker)!,
            type: r.type,
            date: toDate(r.date),
            quantity: r.quantity,
            unitPrice: r.price,
            currency: "BRL" as const,
            fxRate: 1,
            notes: `Importado da B3 · ${r.rawCode}${r.fractional ? " (fracionário)" : ""}`,
            importKey: r.importKey,
            importBatchId: batch.id,
            createdAt: new Date(base + n),
          };
        }),
        skipDuplicates: true,
      });

      // aportes automáticos (antes das compras do dia)
      const { count: depositsCreated } = await tx.transaction.createMany({
        data: a.deposits.map((d) => ({
          portfolioId,
          brokerAccountId: accountMap.get(d.brokerAccountId)!,
          type: "DEPOSIT" as const,
          date: toDate(d.date),
          amount: d.amount,
          currency: "BRL" as const,
          fxRate: 1,
          notes: "Aporte automático (importação B3)",
          importBatchId: batch.id,
          createdAt: new Date(base - 1000),
        })),
      });

      const skipped = a.rows.length - imported;
      await tx.importBatch.update({ where: { id: batch.id }, data: { imported, skipped, depositsCreated } });
      return {
        kind: "negociacao" as const,
        batchId: batch.id,
        imported,
        skipped,
        depositsCreated,
        assetsCreated: createdAssetIds.length,
        accountsCreated,
      };
    },
    { timeout: 60_000, maxWait: 10_000 },
  );
}
