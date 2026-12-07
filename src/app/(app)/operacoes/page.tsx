import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeftRight, Plus, Upload } from "lucide-react";
import { TransactionsList } from "@/components/portfolio/transactions-list";
import { BlockPrivacyToggle, PrivacyScope } from "@/components/privacy/privacy";
import { buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { requireUser } from "@/lib/session";
import { listTransactions } from "@/server/queries/lists";

export const metadata: Metadata = { title: "Operações" };

export default async function TransactionsPage() {
  const user = await requireUser();
  const items = await listTransactions(user.id);
  const multiPortfolio = new Set(items.map((i) => i.portfolio)).size > 1;

  return (
    <PrivacyScope id="operacoes">
      <PageHeader
        title="Operações"
        description="Extrato de todas as carteiras e corretoras."
        actions={
          <>
            {items.length > 0 && <BlockPrivacyToggle className="m-0 p-2.5" />}
            <Link href="/operacoes/importar" className={buttonClasses("outline")}>
              <Upload className="h-4 w-4" /> Importar da B3
            </Link>
            <Link href="/operacoes/nova" className={buttonClasses("primary")}>
              <Plus className="h-4 w-4" /> Nova operação
            </Link>
          </>
        }
      />
      <Card className="pt-4">
        {items.length ? (
          <TransactionsList items={items} showPortfolio={multiPortfolio} />
        ) : (
          <EmptyState icon={<ArrowLeftRight className="h-6 w-6" />} title="Nenhuma operação" description="Suas compras, vendas, proventos e movimentações aparecerão aqui." />
        )}
      </Card>
    </PrivacyScope>
  );
}
