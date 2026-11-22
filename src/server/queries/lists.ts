import "server-only";
import { prisma } from "@/lib/db";
import type { TxItem } from "@/components/portfolio/transactions-list";

export async function listTransactions(userId: string, opts: { portfolioId?: string; take?: number } = {}): Promise<TxItem[]> {
  const txs = await prisma.transaction.findMany({
    where: { portfolio: { userId }, ...(opts.portfolioId ? { portfolioId: opts.portfolioId } : {}) },
    include: {
      asset: { select: { ticker: true, name: true } },
      brokerAccount: { select: { nickname: true, broker: { select: { name: true } } } },
      portfolio: { select: { name: true } },
    },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: opts.take,
  });
  return txs.map((t) => ({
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
  }));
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
