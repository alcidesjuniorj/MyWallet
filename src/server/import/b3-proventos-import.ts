import "server-only";
import { prisma } from "@/lib/db";
import { D } from "@/lib/finance/decimal";
import { quantity as fmtQty } from "@/lib/format";
import { B3FormatError, type InstitutionInfo } from "@/lib/import/b3";
import {
  B3_PROVENTOS_SOURCE,
  checkIncomeQuantity,
  incomeTxType,
  parseB3Proventos,
  type B3IncomeRow,
} from "@/lib/import/b3-proventos";
import type {
  ImportOverrides,
  ImportPreview,
  ImportPreviewAsset,
  ImportResult,
  ImportRowStatus,
  IncomeTxType,
} from "@/lib/import/types";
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

type Row = B3IncomeRow & { file: string; id: string };

interface Analysis {
  preview: ImportPreview;
  rows: Row[];
  status: ImportRowStatus[];
  txType: (IncomeTxType | null)[];
  institutions: Map<string, InstitutionInfo>;
  existingAssets: Map<string, string>;
}

function parseAll(sheets: SheetFile[]) {
  const rows: Row[] = [];
  const parseErrors: ImportPreview["parseErrors"] = [];
  sheets.forEach((s, fi) => {
    let parsed: ReturnType<typeof parseB3Proventos>;
    try {
      parsed = parseB3Proventos(s.sheet);
    } catch (e) {
      if (e instanceof B3FormatError) throw new ImportError(`${s.name}: ${e.message}`);
      throw e;
    }
    rows.push(...parsed.rows.map((r) => ({ ...r, file: s.name, id: `${fi}:${r.line}` })));
    parseErrors.push(...parsed.errors.map((e) => ({ ...e, file: s.name })));
  });
  return { rows, parseErrors };
}

/** Relatório "Proventos Recebidos": analisa sem gravar. */
export async function analyzeProventos(
  userId: string,
  sheets: SheetFile[],
  portfolioId: string,
  overrides: ImportOverrides = {},
): Promise<Analysis> {
  const ctx = await loadImportContext(userId, portfolioId);
  const { rows, parseErrors } = parseAll(sheets);
  if (!rows.length && !parseErrors.length) throw new ImportError("O arquivo não tem proventos.");

  const supported = rows.filter((r) => r.kind !== "UNSUPPORTED");
  const { brokers, institutions, accountOf } = resolveBrokers(supported.length ? supported : rows, ctx, overrides);
  const tickers = [...new Set(supported.map((r) => r.ticker))];
  const assetsInfo = await resolveAssets(userId, tickers, overrides);
  const { assetOf } = assetsInfo;
  const productName = new Map(supported.map((r) => [r.ticker, r.productName]));
  const described = new Map(tickers.map((t) => [t, assetsInfo.describe(t, productName.get(t))]));

  const status: ImportRowStatus[] = rows.map(() => "new");
  const messages: (string | undefined)[] = rows.map(() => undefined);
  const warnings: (string | undefined)[] = rows.map(() => undefined);
  const txType: (IncomeTxType | null)[] = rows.map((r) =>
    r.kind === "UNSUPPORTED" ? null : incomeTxType(r.kind, described.get(r.ticker)!.assetClass),
  );

  const alreadyKeys = await existingImportKeys(portfolioId, rows.map((r) => r.importKey));
  const realAccountIds = [...new Set([...accountOf.values()].filter((id) => !id.startsWith("new:")))];
  const existingTxs = await prisma.transaction.findMany({
    where: { portfolioId, brokerAccountId: { in: realAccountIds } },
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
  });

  // lançamentos manuais iguais: mesma conta, ativo, tipo, data e valor líquido
  const sig = (acc: string, asset: string, type: string, date: string, net: string) => [acc, asset, type, date, net].join("|");
  const manual = new Map<string, number>();
  for (const t of existingTxs) {
    if (t.importKey || !t.assetId) continue;
    const net = D(t.amount.toString()).sub(t.taxes.toString()).toDecimalPlaces(2).toString();
    const k = sig(t.brokerAccountId, t.assetId, t.type, t.date.toISOString().slice(0, 10), net);
    manual.set(k, (manual.get(k) ?? 0) + 1);
  }

  // operações por conta + ativo, para conferir a quantidade
  const txsByKey = new Map<string, typeof existingTxs>();
  for (const t of existingTxs) {
    if (!t.assetId) continue;
    const k = `${t.brokerAccountId}|${t.assetId}`;
    txsByKey.set(k, [...(txsByKey.get(k) ?? []), t]);
  }

  const inUpload = new Set<string>();
  rows.forEach((r, i) => {
    if (r.kind === "UNSUPPORTED") {
      status[i] = "unsupported";
      messages[i] = `"${r.eventRaw}" não é importado (ex.: venda de frações). Lance manualmente, se necessário.`;
      return;
    }
    if (!txType[i]) {
      status[i] = "unsupported";
      messages[i] = `"${r.eventRaw}" não é importado para renda fixa. Lance manualmente, se necessário.`;
      return;
    }
    if (alreadyKeys.has(r.importKey)) {
      status[i] = "imported";
      messages[i] = "Já importado anteriormente nesta carteira";
      return;
    }
    if (inUpload.has(r.importKey)) {
      status[i] = "duplicate";
      messages[i] = "Linha repetida em outro arquivo enviado";
      return;
    }
    inUpload.add(r.importKey);
    const acc = accountOf.get(r.instKey)!;
    const asset = assetOf(r.ticker);
    const k = sig(acc, asset, txType[i]!, r.date, r.netValue);
    const n = manual.get(k) ?? 0;
    if (n > 0) {
      manual.set(k, n - 1);
      status[i] = "duplicate";
      messages[i] = "Já existe um lançamento manual igual (mesma data, conta, tipo e valor)";
      return;
    }
    // conferência informativa da quantidade (não bloqueia); o reembolso do aluguel vem sem quantidade
    if (r.kind === "REFUND") return;
    const check = checkIncomeQuantity((txsByKey.get(`${acc}|${asset}`) ?? []).map(toFin), r.date, r.quantity);
    if (!check.ok) {
      warnings[i] = check.hasPosition
        ? `Quantidade na B3: ${fmtQty(Number(r.quantity))} · na carteira em ${brDate(r.date)}: ${fmtQty(check.positionAtPayment)}. Confira compras, bonificações ou desdobramentos.`
        : `Sem posição de ${r.ticker} nesta corretora na carteira. Importe as negociações para o preço médio e o yield ficarem corretos.`;
    }
  });

  const assets: ImportPreviewAsset[] = tickers.map((ticker) => {
    const mine = rows.map((r, i) => ({ r, i })).filter(({ r }) => r.ticker === ticker && r.kind !== "UNSUPPORTED");
    const total = mine.filter(({ i }) => status[i] === "new").reduce((acc, { r }) => acc.add(r.netValue), D(0));
    return {
      ticker,
      rawCodes: [...new Set(mine.map(({ r }) => r.rawCode))],
      rows: mine.length,
      ...described.get(ticker)!,
      netQuantity: 0,
      incomeTotal: total.toNumber(),
    };
  });

  const counts = emptyCounts();
  counts.total = rows.length;
  status.forEach((s) => counts[s]++);
  counts.parseErrors = parseErrors.length;
  const incomeByType: Record<IncomeTxType, number> = { DIVIDEND: 0, JCP: 0, FII_INCOME: 0, INCOME_REFUND: 0, CAPITAL_RETURN: 0 };
  rows.forEach((r, i) => {
    if (status[i] === "new" && txType[i]) incomeByType[txType[i]!] = D(incomeByType[txType[i]!]).add(r.netValue).toNumber();
  });
  const dates = rows.map((r) => r.date).sort();

  const preview: ImportPreview = {
    kind: "proventos",
    fileNames: sheets.map((s) => s.name),
    portfolioId,
    period: dates.length ? { from: dates[0], to: dates[dates.length - 1] } : null,
    counts,
    totalValue: { buys: 0, sells: 0 },
    incomeByType,
    brokers,
    assets: assets.sort((a, b) => Number(a.exists) - Number(b.exists) || a.ticker.localeCompare(b.ticker)),
    rows: rows
      .map((r, i) => ({
        id: r.id,
        file: r.file,
        line: r.line,
        date: r.date,
        rawCode: r.rawCode,
        ticker: r.ticker,
        fractional: r.rawCode !== r.ticker,
        instKey: r.instKey,
        quantity: Number(r.quantity),
        price: Number(r.unitPrice),
        value: Number(r.netValue),
        status: status[i],
        message: messages[i],
        event: r.eventRaw,
        incomeType: txType[i],
        warning: warnings[i],
      }))
      .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id)),
    parseErrors,
    deposits: [],
    accounts: ctx.accountsForSelect,
  };

  return { preview, rows, status, txType, institutions, existingAssets: assetsInfo.existingAssets };
}

/** Grava a importação de proventos (tudo ou nada). Valor líquido em `amount`, sem IR separado. */
export async function commitProventos(
  userId: string,
  sheets: SheetFile[],
  portfolioId: string,
  overrides: ImportOverrides = {},
): Promise<ImportResult> {
  const a = await analyzeProventos(userId, sheets, portfolioId, overrides);
  const newIdx = a.status.flatMap((s, i) => (s === "new" ? [i] : []));
  if (!newIdx.length) throw new ImportError("Nenhum provento novo para importar: todos já estão na carteira ou não são suportados.");

  return prisma.$transaction(
    async (tx) => {
      const { accountMap, accountsCreated } = await persistAccounts(
        tx,
        userId,
        a.preview.brokers,
        a.institutions,
        new Set(newIdx.map((i) => a.rows[i].instKey)),
      );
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
          source: B3_PROVENTOS_SOURCE,
          fileName: joinFileNames(a.preview.fileNames),
          rowsInFile: a.rows.length,
          imported: 0,
          skipped: 0,
          depositsCreated: 0,
          createdAssetIds,
        },
      });

      const ordered = [...newIdx].sort((x, y) => a.rows[x].date.localeCompare(a.rows[y].date) || y - x);
      const base = Date.now();
      const { count: imported } = await tx.transaction.createMany({
        data: ordered.map((i, n) => {
          const r = a.rows[i];
          return {
            portfolioId,
            brokerAccountId: accountMap.get(r.instKey)!,
            assetId: assetMap.get(r.ticker)!,
            type: a.txType[i]!,
            date: toDate(r.date),
            amount: r.netValue,
            taxes: 0,
            currency: "BRL" as const,
            fxRate: 1,
            notes: `Importado da B3 · ${r.eventRaw} · ${fmtQty(Number(r.quantity))} × ${r.unitPrice}`,
            importKey: r.importKey,
            importBatchId: batch.id,
            createdAt: new Date(base + n),
          };
        }),
        skipDuplicates: true,
      });

      const skipped = a.rows.length - imported;
      await tx.importBatch.update({ where: { id: batch.id }, data: { imported, skipped } });
      return {
        kind: "proventos" as const,
        batchId: batch.id,
        imported,
        skipped,
        depositsCreated: 0,
        assetsCreated: createdAssetIds.length,
        accountsCreated,
      };
    },
    { timeout: 60_000, maxWait: 10_000 },
  );
}
