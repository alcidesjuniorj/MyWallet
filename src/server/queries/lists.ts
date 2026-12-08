import "server-only";
import type { Prisma, TransactionType } from "@prisma/client";
import { prisma } from "@/lib/db";
import { TX_GROUP, type TxGroup } from "@/lib/constants";
import type { TxItem } from "@/components/portfolio/transactions-list";

const TX_INCLUDE = {
  asset: { select: { ticker: true, name: true } },
  brokerAccount: { select: { nickname: true, broker: { select: { name: true } } } },
  portfolio: { select: { name: true } },
} satisfies Prisma.TransactionInclude;

const TX_ORDER: Prisma.TransactionOrderByWithRelationInput[] = [{ date: "desc" }, { createdAt: "desc" }];

export async function listTransactions(userId: string, opts: { portfolioId?: string; take?: number } = {}): Promise<TxItem[]> {
  const txs = await prisma.transaction.findMany({
    where: { portfolio: { userId }, ...(opts.portfolioId ? { portfolioId: opts.portfolioId } : {}) },
    include: TX_INCLUDE,
    orderBy: TX_ORDER,
    take: opts.take,
  });
  return txs.map(toTxItem);
}

/** Extrato paginado no banco, com filtro por grupos de tipo e busca por ativo/corretora. */
export async function listTransactionsPage(
  userId: string,
  opts: { groups: TxGroup[]; q: string; page: number; perPage: number },
): Promise<{ items: TxItem[]; total: number; page: number; totalPages: number; hasAny: boolean }> {
  const base: Prisma.TransactionWhereInput = { portfolio: { userId } };
  const where: Prisma.TransactionWhereInput = { ...base };
  if (opts.groups.length) {
    const types = (Object.keys(TX_GROUP) as TransactionType[]).filter((t) => opts.groups.includes(TX_GROUP[t]));
    where.type = { in: types };
  }
  const q = opts.q.trim();
  if (q)
    where.OR = [
      { asset: { ticker: { contains: q, mode: "insensitive" } } },
      { asset: { name: { contains: q, mode: "insensitive" } } },
      { brokerAccount: { nickname: { contains: q, mode: "insensitive" } } },
      { brokerAccount: { broker: { name: { contains: q, mode: "insensitive" } } } },
    ];

  const filtered = opts.groups.length > 0 || q.length > 0;
  const [total, any] = await Promise.all([
    prisma.transaction.count({ where }),
    filtered ? prisma.transaction.count({ where: base, take: 1 }) : Promise.resolve(-1),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / opts.perPage));
  const page = Math.min(opts.page, totalPages);
  const txs = total
    ? await prisma.transaction.findMany({ where, include: TX_INCLUDE, orderBy: TX_ORDER, skip: (page - 1) * opts.perPage, take: opts.perPage })
    : [];
  return { items: txs.map(toTxItem), total, page, totalPages, hasAny: filtered ? any > 0 : total > 0 };
}

/** Há operações em mais de uma carteira (para exibir o nome da carteira no extrato). */
export async function hasMultiplePortfolioTransactions(userId: string) {
  const n = await prisma.portfolio.count({ where: { userId, transactions: { some: {} } } });
  return n > 1;
}

type TxRow = Prisma.TransactionGetPayload<{ include: typeof TX_INCLUDE }>;

function toTxItem(t: TxRow): TxItem {
  return {
    id: t.id,
    date: t.date.toISOString(),
    type: t.type,
    ticker: t.asset?.ticker ?? null,
    assetName: t.asset?.name ?? null,
    broker: t.brokerAccount.nickname || t.brokerAccount.broker.name,
    portfolio: t.portfolio.name,
    quantity: Number(t.quantity),
    unitPrice: Number(t.unitPrice),
    amount: Number(t.amount),
    fees: Number(t.fees),
    taxes: Number(t.taxes),
    ratio: t.ratio === null ? null : Number(t.ratio),
    currency: t.currency,
    notes: t.notes,
  };
}

export async function getFormOptions(userId: string) {
  const [portfolios, accounts, assets, fx] = await Promise.all([
    prisma.portfolio.findMany({ where: { userId }, select: { id: true, name: true, color: true }, orderBy: { createdAt: "asc" } }),
    prisma.brokerAccount.findMany({
      where: { userId, active: true },
      select: { id: true, nickname: true, broker: { select: { name: true } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.asset.findMany({
      where: { userId },
      select: { id: true, ticker: true, name: true, assetClass: true, currency: true },
      orderBy: { ticker: "asc" },
    }),
    prisma.fxRate.findUnique({ where: { pair: "USDBRL" } }),
  ]);
  return {
    portfolios,
    accounts: accounts.map((a) => ({ id: a.id, name: a.nickname || a.broker.name })),
    assets,
    usdBrl: fx ? Number(fx.rate) : null,
  };
}
