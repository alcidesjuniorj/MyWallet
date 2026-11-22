import type { Metadata } from "next";
import type { TransactionType } from "@prisma/client";
import { TransactionForm } from "@/components/transactions/transaction-form";
import { PageHeader } from "@/components/ui/misc";
import { TX_TYPES } from "@/lib/constants";
import { requireUser } from "@/lib/session";
import { getFormOptions } from "@/server/queries/lists";

export const metadata: Metadata = { title: "Nova operação" };

type Props = { searchParams: Promise<{ portfolio?: string; type?: string; asset?: string }> };

export default async function NewTransactionPage({ searchParams }: Props) {
  const user = await requireUser();
  const sp = await searchParams;
  const options = await getFormOptions(user.id);
  const type = TX_TYPES.includes(sp.type as TransactionType) ? (sp.type as TransactionType) : undefined;

  return (
    <>
      <PageHeader title="Nova operação" description="Compras, vendas, proventos, aluguéis e movimentações de saldo." />
      <TransactionForm options={options} defaults={{ portfolioId: sp.portfolio, type, assetId: sp.asset }} />
    </>
  );
}
