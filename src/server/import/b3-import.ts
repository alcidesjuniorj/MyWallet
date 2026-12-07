import "server-only";
import { readSheet } from "read-excel-file/node";
import type { AssetClass } from "@prisma/client";
import { ASSET_CLASSES, DEFAULT_CURRENCY, DEFAULT_SOURCE } from "@/lib/constants";
import { prisma } from "@/lib/db";
import { D } from "@/lib/finance/decimal";
import { quantity as fmtQty } from "@/lib/format";
import {
  B3_SOURCE,
  B3FormatError,
  findInvalidSells,
  guessAssetClass,
  institutionInfo,
  parseB3Negociacao,
  planAutoDeposits,
  type B3Row,
  type InstitutionInfo,
  type PlannedDeposit,
  type SimTx,
} from "@/lib/import/b3";
import type {
  ImportOverrides,
  ImportPreview,
  ImportPreviewAsset,
  ImportPreviewBroker,
  ImportResult,
  ImportRowStatus,
} from "@/lib/import/types";
import { mapLimit } from "@/lib/quotes/http";
import { lookupB3Ticker } from "@/lib/quotes/search";
import { toFin } from "@/server/queries/portfolio-view";

export class ImportError extends Error {}

const NEW = "new";
const vAccount = (key: string) => `new:${key}`;
const vAsset = (ticker: string) => `new:${ticker}`;
const toDate = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
const brDate = (ymd: string) => ymd.split("-").reverse().join("/");

interface Analysis {
  preview: ImportPreview;
  rows: B3Row[];
  status: ImportRowStatus[];
  institutions: Map<string, InstitutionInfo>;
  /** ticker → id do ativo existente */
  existingAssets: Map<string, string>;
  deposits: PlannedDeposit[];
}

export interface ImportFile {
  name: string;
  buffer: Buffer;
}

async function readRows(file: ImportFile) {
  let sheet: unknown[][];
  try {
    sheet = (await readSheet(file.buffer)) as unknown[][];
  } catch {
    throw new ImportError("Não foi possível ler a planilha. Envie o arquivo .xlsx exportado da Área do Investidor da B3.");
  }
  try {
    return parseB3Negociacao(sheet);
  } catch (e) {
    if (e instanceof B3FormatError) throw new ImportError(e.message);
    throw e;
  }
}

/** Analisa o arquivo sem gravar nada: o que é novo, já importado, duplicado ou inválido. */
export async function analyzeB3File(
  userId: string,
  file: ImportFile,
  portfolioId: string,
  overrides: ImportOverrides = {},
): Promise<Analysis> {
  const portfolio = await prisma.portfolio.findFirst({ where: { id: portfolioId, userId } });
  if (!portfolio) throw new ImportError("Selecione a carteira de destino.");

  const { rows, errors: parseErrors } = await readRows(file);
  if (!rows.length && !parseErrors.length) throw new ImportError("O arquivo não tem negociações.");

  const [accounts, aliases] = await Promise.all([
    prisma.brokerAccount.findMany({
      where: { userId, active: true },
      include: { broker: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.brokerAlias.findMany({ where: { userId } }),
  ]);
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const accountName = (id: string) => {
    const a = accountById.get(id);
    return a ? a.nickname || a.broker.name : null;
  };

  // ---- Corretoras: nome do arquivo → conta do titular
  const institutions = new Map<string, InstitutionInfo>();
  const brokerAgg = new Map<string, { raw: Set<string>; rows: number }>();
  for (const r of rows) {
    if (!institutions.has(r.instKey)) institutions.set(r.instKey, institutionInfo(r.institution));
    const agg = brokerAgg.get(r.instKey) ?? { raw: new Set<string>(), rows: 0 };
    agg.raw.add(r.institution);
    agg.rows++;
    brokerAgg.set(r.instKey, agg);
  }
  const brokers: ImportPreviewBroker[] = [...brokerAgg].map(([key, agg]) => {
    const info = institutions.get(key)!;
    const override = overrides.accounts?.[key];
    let accountId: string = NEW;
    let matchedBy: ImportPreviewBroker["matchedBy"] = "new";
    if (override && (override === NEW || accountById.has(override))) {
      accountId = override;
      matchedBy = "override";
    } else {
      const alias = aliases.find((a) => a.alias === key && accountById.has(a.brokerAccountId));
      const byName = accounts.find((a) => a.broker.name.toLowerCase() === info.name.toLowerCase());
      if (alias) [accountId, matchedBy] = [alias.brokerAccountId, "alias"];
      else if (byName) [accountId, matchedBy] = [byName.id, "name"];
    }
    return { key, name: info.name, rawNames: [...agg.raw], rows: agg.rows, accountId, matchedBy };
  });
  const accountOf = new Map(brokers.map((b) => [b.key, b.accountId === NEW ? vAccount(b.key) : b.accountId]));

  // ---- Ativos: código normalizado, sem duplicar
  const tickers = [...new Set(rows.map((r) => r.ticker))];
  const existing = await prisma.asset.findMany({ where: { userId, ticker: { in: tickers } } });
  const existingAssets = new Map(existing.map((a) => [a.ticker, a.id]));
  const toLookup = tickers.filter((t) => !existingAssets.has(t) && !overrides.assets?.[t]);
  const lookups = new Map(
    await mapLimit(toLookup, 4, async (t) => [t, await lookupB3Ticker(t)] as const),
  );
  const assetOf = (ticker: string) => existingAssets.get(ticker) ?? vAsset(ticker);

  // ---- Situação de cada linha
  const status: ImportRowStatus[] = rows.map(() => "new");
  const messages: (string | undefined)[] = rows.map(() => undefined);

  const already = await prisma.transaction.findMany({
    where: { portfolioId, importKey: { in: rows.map((r) => r.importKey) } },
    select: { importKey: true },
  });
  const alreadyKeys = new Set(already.map((t) => t.importKey));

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

  rows.forEach((r, i) => {
    if (alreadyKeys.has(r.importKey)) {
      status[i] = "imported";
      messages[i] = "Já importada anteriormente nesta carteira";
      return;
    }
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
    messages[ref] = `Venda de ${fmtQty(Number(r.quantity))} maior que o disponível na ${accountName(b.accountId) ?? b.name} em ${brDate(r.date)}: ${fmtQty(available.toNumber())}`;
  }

  // ---- Aportes automáticos (somente onde o saldo ficaria negativo)
  const deposits = planAutoDeposits(sim.filter((t) => t.ref === undefined || !invalid.has(t.ref)));
  const keyOfAccount = new Map([...accountOf].map(([k, id]) => [id, k]));

  // ---- Resumo dos ativos
  const assets: ImportPreviewAsset[] = tickers.map((ticker) => {
    const own = existing.find((a) => a.ticker === ticker);
    const mine = rows.map((r, i) => ({ r, i })).filter(({ r }) => r.ticker === ticker);
    const net = mine
      .filter(({ i }) => status[i] === "new")
      .reduce((acc, { r }) => (r.type === "BUY" ? acc.add(r.quantity) : acc.sub(r.quantity)), D(0));
    const ov = overrides.assets?.[ticker];
    const look = lookups.get(ticker);
    return {
      ticker,
      rawCodes: [...new Set(mine.map(({ r }) => r.rawCode))],
      rows: mine.length,
      exists: !!own,
      name: own?.name ?? ov?.name ?? look?.name ?? ticker,
      assetClass: own?.assetClass ?? ov?.assetClass ?? guessAssetClass(ticker, look),
      netQuantity: net.toNumber(),
    };
  });

  const count = (s: ImportRowStatus) => status.filter((x) => x === s).length;
  const dates = rows.map((r) => r.date).sort();
  const sum = (t: "BUY" | "SELL") =>
    rows.reduce((acc, r) => (r.type === t ? acc.add(r.value) : acc), D(0)).toNumber();

  const preview: ImportPreview = {
    fileName: file.name,
    portfolioId,
    period: dates.length ? { from: dates[0], to: dates[dates.length - 1] } : null,
    counts: {
      total: rows.length,
      buys: rows.filter((r) => r.type === "BUY").length,
      sells: rows.filter((r) => r.type === "SELL").length,
      new: count("new"),
      imported: count("imported"),
      duplicate: count("duplicate"),
      error: count("error"),
      parseErrors: parseErrors.length,
    },
    totalValue: { buys: sum("BUY"), sells: sum("SELL") },
    brokers,
    assets: assets.sort((a, b) => Number(a.exists) - Number(b.exists) || a.ticker.localeCompare(b.ticker)),
    rows: rows
      .map((r, i) => ({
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
      .sort((a, b) => b.date.localeCompare(a.date) || a.line - b.line),
    parseErrors,
    deposits: deposits.map((d) => ({ brokerKey: keyOfAccount.get(d.brokerAccountId)!, date: d.date, amount: Number(d.amount) })),
    accounts: accounts.map((a) => ({ id: a.id, name: a.nickname || a.broker.name, brokerName: a.broker.name })),
  };

  return { preview, rows, status, institutions, existingAssets, deposits };
}

/** Grava a importação (tudo ou nada). */
export async function commitB3Import(
  userId: string,
  file: ImportFile,
  portfolioId: string,
  overrides: ImportOverrides = {},
): Promise<ImportResult> {
  const a = await analyzeB3File(userId, file, portfolioId, overrides);
  const newIdx = a.status.flatMap((s, i) => (s === "new" ? [i] : []));
  if (!newIdx.length) throw new ImportError("Nenhuma operação nova para importar: todas já estão na carteira ou têm erro.");

  return prisma.$transaction(
    async (tx) => {
      // 1) contas nas corretoras (cria as que faltam) + memoriza o nome do arquivo → conta
      const accountMap = new Map<string, string>();
      let accountsCreated = 0;
      for (const b of a.preview.brokers) {
        let realId = b.accountId;
        if (realId === NEW) {
          const info = a.institutions.get(b.key)!;
          let broker = await tx.broker.findFirst({
            where: info.known ? { name: info.name, userId: null } : { name: info.name, OR: [{ userId: null }, { userId }] },
          });
          broker ??= await tx.broker.create({ data: { name: info.name, country: "BR", userId: info.known ? null : userId } });
          const acc = await tx.brokerAccount.create({ data: { userId, brokerId: broker.id } });
          realId = acc.id;
          accountsCreated++;
        }
        accountMap.set(vAccount(b.key), realId);
        accountMap.set(realId, realId);
        accountMap.set(b.key, realId);
        await tx.brokerAlias.upsert({
          where: { userId_alias: { userId, alias: b.key } },
          create: { userId, alias: b.key, brokerAccountId: realId },
          update: { brokerAccountId: realId },
        });
      }

      // 2) ativos novos: um por código normalizado (KLBN4F e KLBN4 → KLBN4)
      const assetMap = new Map(a.existingAssets);
      const createdAssetIds: string[] = [];
      const neededTickers = new Set(newIdx.map((i) => a.rows[i].ticker));
      for (const asset of a.preview.assets) {
        if (assetMap.has(asset.ticker) || !neededTickers.has(asset.ticker)) continue;
        const cls: AssetClass = ASSET_CLASSES.includes(asset.assetClass) ? asset.assetClass : "STOCK_BR";
        const found = await tx.asset.findUnique({ where: { userId_ticker: { userId, ticker: asset.ticker } } });
        if (found) {
          assetMap.set(asset.ticker, found.id);
          continue;
        }
        const created = await tx.asset.create({
          data: {
            userId,
            ticker: asset.ticker,
            name: asset.name.slice(0, 120) || asset.ticker,
            assetClass: cls,
            currency: DEFAULT_CURRENCY[cls],
            quoteSource: DEFAULT_SOURCE[cls],
          },
        });
        assetMap.set(asset.ticker, created.id);
        createdAssetIds.push(created.id);
      }

      // 3) lote + operações (ordem cronológica, compras antes de vendas no mesmo dia)
      const batch = await tx.importBatch.create({
        data: {
          userId,
          portfolioId,
          source: B3_SOURCE,
          fileName: file.name.slice(0, 200),
          rowsInFile: a.rows.length,
          imported: 0,
          skipped: 0,
          depositsCreated: 0,
          createdAssetIds,
        },
      });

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

      // 4) aportes automáticos (antes das compras do dia)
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

      return { batchId: batch.id, imported, skipped, depositsCreated, assetsCreated: createdAssetIds.length, accountsCreated };
    },
    { timeout: 60_000, maxWait: 10_000 },
  );
}

/** Desfaz uma importação: remove as operações e aportes do lote e os ativos que ela criou (se ficarem sem operações). */
export async function undoImportBatch(userId: string, batchId: string) {
  const batch = await prisma.importBatch.findFirst({ where: { id: batchId, userId } });
  if (!batch) throw new ImportError("Importação não encontrada.");
  const assetIds = Array.isArray(batch.createdAssetIds) ? (batch.createdAssetIds as string[]) : [];
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.transaction.deleteMany({ where: { importBatchId: batch.id } });
    const { count: assetsRemoved } = await tx.asset.deleteMany({
      where: { id: { in: assetIds }, userId, transactions: { none: {} } },
    });
    await tx.importBatch.delete({ where: { id: batch.id } });
    return { removed: count, assetsRemoved };
  });
}

export async function listImportBatches(userId: string) {
  return prisma.importBatch.findMany({
    where: { userId },
    include: { portfolio: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 10,
  });
}
