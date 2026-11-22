import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TransactionForm } from "@/components/transactions/transaction-form";
import { PageHeader } from "@/components/ui/misc";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { getFormOptions } from "@/server/queries/lists";

export const metadata: Metadata = { title: "Editar operação" };

export default async function EditTransactionPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const [tx, options] = await Promise.all([
    prisma.transaction.findFirst({ where: { id, portfolio: { userId: user.id } }, include: { asset: true } }),
    getFormOptions(user.id),
  ]);
  if (!tx) notFound();

  // conta desativada continua selecionável para a própria operação
  if (!options.accounts.some((a) => a.id === tx.brokerAccountId)) {
    const acc = await prisma.brokerAccount.findUnique({ where: { id: tx.brokerAccountId }, include: { broker: true } });
    if (acc) options.accounts.push({ id: acc.id, name: `${acc.nickname || acc.broker.name} (inativa)` });
  }

  return (
    <>
      <PageHeader title="Editar operação" description="Posição, preço médio e saldo são recalculados automaticamente." />
      <TransactionForm
        options={options}
        initial={{
          id: tx.id,
          type: tx.type,
          portfolioId: tx.portfolioId,
          brokerAccountId: tx.brokerAccountId,
          asset: tx.asset
            ? { id: tx.asset.id, ticker: tx.asset.ticker, name: tx.asset.name, assetClass: tx.asset.assetClass, currency: tx.asset.currency }
            : null,
          date: tx.date.toISOString(),
          quantity: Number(tx.quantity),
          unitPrice: Number(tx.unitPrice),
          amount: Number(tx.amount),
          fees: Number(tx.fees),
          taxes: Number(tx.taxes),
          ratio: tx.ratio === null ? null : Number(tx.ratio),
          currency: tx.currency,
          fxRate: Number(tx.fxRate),
          notes: tx.notes,
        }}
      />
    </>
  );
}
