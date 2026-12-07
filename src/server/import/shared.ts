import "server-only";
import { readSheet } from "read-excel-file/node";
import type { AssetClass, Prisma } from "@prisma/client";
import { ASSET_CLASSES, DEFAULT_CURRENCY, DEFAULT_SOURCE } from "@/lib/constants";
import { prisma } from "@/lib/db";
import { guessAssetClass, institutionInfo, type InstitutionInfo } from "@/lib/import/b3";
import { detectB3Report } from "@/lib/import/b3-proventos";
import type { ImportKind, ImportOverrides, ImportPreview, ImportPreviewAsset, ImportPreviewBroker } from "@/lib/import/types";
import { mapLimit } from "@/lib/quotes/http";
import { lookupB3Ticker } from "@/lib/quotes/search";

export class ImportError extends Error {}

export const NEW = "new";
export const vAccount = (key: string) => `new:${key}`;
export const vAsset = (ticker: string) => `new:${ticker}`;
export const toDate = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
export const brDate = (ymd: string) => ymd.split("-").reverse().join("/");

export interface ImportFile {
  name: string;
  buffer: Buffer;
}

export interface SheetFile {
  name: string;
  sheet: unknown[][];
}

type Tx = Prisma.TransactionClient;

// ---------------------------------------------------------------------------
// Arquivos

export async function readSheets(files: ImportFile[]): Promise<SheetFile[]> {
  const out: SheetFile[] = [];
  for (const f of files) {
    try {
      out.push({ name: f.name, sheet: (await readSheet(f.buffer)) as unknown[][] });
    } catch {
      throw new ImportError(`Não foi possível ler "${f.name}". Envie o arquivo .xlsx exportado da Área do Investidor da B3.`);
    }
  }
  return out;
}

/** Tipo de relatório (todos os arquivos enviados juntos precisam ser do mesmo tipo). */
export function detectKind(sheets: SheetFile[]): ImportKind {
  const kinds = sheets.map((s) => ({ name: s.name, kind: detectB3Report(s.sheet) }));
  const unknown = kinds.find((k) => !k.kind);
  if (unknown)
    throw new ImportError(
      `"${unknown.name}" não é um relatório reconhecido. Use "Negociação" ou "Proventos Recebidos" da Área do Investidor da B3.`,
    );
  const set = new Set(kinds.map((k) => k.kind));
  if (set.size > 1) throw new ImportError("Envie juntos apenas arquivos do mesmo tipo: só Negociação ou só Proventos Recebidos.");
  return kinds[0].kind!;
}

// ---------------------------------------------------------------------------
// Contexto do titular

export async function loadImportContext(userId: string, portfolioId: string) {
  const portfolio = await prisma.portfolio.findFirst({ where: { id: portfolioId, userId } });
  if (!portfolio) throw new ImportError("Selecione a carteira de destino.");
  const [accounts, aliases] = await Promise.all([
    prisma.brokerAccount.findMany({ where: { userId, active: true }, include: { broker: true }, orderBy: { createdAt: "asc" } }),
    prisma.brokerAlias.findMany({ where: { userId } }),
  ]);
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  return {
    accounts,
    aliases,
    accountById,
    accountName: (id: string) => {
      const a = accountById.get(id);
      return a ? a.nickname || a.broker.name : null;
    },
    accountsForSelect: accounts.map((a) => ({ id: a.id, name: a.nickname || a.broker.name, brokerName: a.broker.name })),
  };
}
export type ImportContext = Awaited<ReturnType<typeof loadImportContext>>;

/** Nome da instituição no arquivo → conta do titular: escolha na tela → memorizada → mesmo nome no catálogo → criar. */
export function resolveBrokers(
  rows: Array<{ instKey: string; institution: string }>,
  ctx: ImportContext,
  overrides: ImportOverrides,
) {
  const institutions = new Map<string, InstitutionInfo>();
  const agg = new Map<string, { raw: Set<string>; rows: number }>();
  for (const r of rows) {
    if (!institutions.has(r.instKey)) institutions.set(r.instKey, institutionInfo(r.institution));
    const a = agg.get(r.instKey) ?? { raw: new Set<string>(), rows: 0 };
    a.raw.add(r.institution);
    a.rows++;
    agg.set(r.instKey, a);
  }
  const brokers: ImportPreviewBroker[] = [...agg].map(([key, a]) => {
    const info = institutions.get(key)!;
    const override = overrides.accounts?.[key];
    let accountId: string = NEW;
    let matchedBy: ImportPreviewBroker["matchedBy"] = "new";
    if (override && (override === NEW || ctx.accountById.has(override))) {
      accountId = override;
      matchedBy = "override";
    } else {
      const alias = ctx.aliases.find((x) => x.alias === key && ctx.accountById.has(x.brokerAccountId));
      const byName = ctx.accounts.find((x) => x.broker.name.toLowerCase() === info.name.toLowerCase());
      if (alias) [accountId, matchedBy] = [alias.brokerAccountId, "alias"];
      else if (byName) [accountId, matchedBy] = [byName.id, "name"];
    }
    return { key, name: info.name, rawNames: [...a.raw], rows: a.rows, accountId, matchedBy };
  });
  const accountOf = new Map(brokers.map((b) => [b.key, b.accountId === NEW ? vAccount(b.key) : b.accountId]));
  return { brokers, institutions, accountOf };
}

/** Ativos existentes pelo código normalizado; para os novos, consulta o Yahoo (classe/nome sugeridos). */
export async function resolveAssets(userId: string, tickers: string[], overrides: ImportOverrides) {
  const existing = await prisma.asset.findMany({ where: { userId, ticker: { in: tickers } } });
  const existingAssets = new Map(existing.map((a) => [a.ticker, a.id]));
  const toLookup = tickers.filter((t) => !existingAssets.has(t) && !overrides.assets?.[t]);
  const lookups = new Map(await mapLimit(toLookup, 4, async (t) => [t, await lookupB3Ticker(t)] as const));
  const assetOf = (ticker: string) => existingAssets.get(ticker) ?? vAsset(ticker);
  /** classe e nome que serão usados para o ativo */
  const describe = (ticker: string, fallbackName?: string): { exists: boolean; name: string; assetClass: AssetClass } => {
    const own = existing.find((a) => a.ticker === ticker);
    if (own) return { exists: true, name: own.name, assetClass: own.assetClass };
    const ov = overrides.assets?.[ticker];
    const look = lookups.get(ticker);
    return {
      exists: false,
      name: ov?.name ?? fallbackName ?? look?.name ?? ticker,
      assetClass: ov?.assetClass ?? guessAssetClass(ticker, look),
    };
  };
  return { existing, existingAssets, assetOf, describe };
}

export async function existingImportKeys(portfolioId: string, keys: string[]) {
  const rows = await prisma.transaction.findMany({
    where: { portfolioId, importKey: { in: keys } },
    select: { importKey: true },
  });
  return new Set(rows.map((r) => r.importKey!));
}

export function emptyCounts(): ImportPreview["counts"] {
  return { total: 0, buys: 0, sells: 0, new: 0, imported: 0, duplicate: 0, error: 0, unsupported: 0, parseErrors: 0 };
}

// ---------------------------------------------------------------------------
// Gravação

/** Cria as contas que faltam (só das corretoras com linhas a importar) e memoriza nome do arquivo → conta. */
export async function persistAccounts(
  tx: Tx,
  userId: string,
  brokers: ImportPreviewBroker[],
  institutions: Map<string, InstitutionInfo>,
  neededKeys: Set<string>,
) {
  const accountMap = new Map<string, string>();
  let accountsCreated = 0;
  for (const b of brokers) {
    let realId = b.accountId;
    if (realId === NEW) {
      if (!neededKeys.has(b.key)) continue;
      const info = institutions.get(b.key)!;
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
  return { accountMap, accountsCreated };
}

/** Cadastra os ativos que faltam: um por código normalizado (KLBN4F e KLBN4 → KLBN4). */
export async function persistAssets(
  tx: Tx,
  userId: string,
  assets: ImportPreviewAsset[],
  existingAssets: Map<string, string>,
  neededTickers: Set<string>,
) {
  const assetMap = new Map(existingAssets);
  const createdAssetIds: string[] = [];
  for (const asset of assets) {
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
  return { assetMap, createdAssetIds };
}

export const joinFileNames = (names: string[]) => {
  const s = names.join(", ");
  return s.length > 200 ? `${s.slice(0, 190)}… (${names.length} arquivos)` : s;
};

// ---------------------------------------------------------------------------
// Lotes

/** Desfaz uma importação: remove os lançamentos do lote e os ativos que ela criou (se ficarem sem operações). */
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
