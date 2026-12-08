import Link from "next/link";
import { cookies } from "next/headers";
import type { Metadata } from "next";
import { ArrowLeftRight, Plus, Upload } from "lucide-react";
import { TransactionsList } from "@/components/portfolio/transactions-list";
import { BlockPrivacyToggle, PrivacyScope } from "@/components/privacy/privacy";
import { buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { PER_PAGE_COOKIE, parseGroups, parsePage, parsePerPage } from "@/lib/pagination";
import { requireUser } from "@/lib/session";
import { hasMultiplePortfolioTransactions, listTransactionsPage } from "@/server/queries/lists";

export const metadata: Metadata = { title: "Operações" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function TransactionsPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireUser();
  const sp = await searchParams;
  const jar = await cookies();

  const groups = parseGroups(one(sp.tipo));
  const q = (one(sp.q) ?? "").slice(0, 80);
  const perPage = parsePerPage(one(sp.por) ?? jar.get(PER_PAGE_COOKIE)?.value);

  const [result, multiPortfolio] = await Promise.all([
    listTransactionsPage(user.id, { groups, q, page: parsePage(one(sp.pagina)), perPage }),
    hasMultiplePortfolioTransactions(user.id),
  ]);

  return (
    <PrivacyScope id="operacoes">
      <PageHeader
        title="Operações"
        description="Extrato de todas as carteiras e corretoras."
        actions={
          <>
            {result.hasAny && <BlockPrivacyToggle className="m-0 p-2.5" />}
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
        {result.hasAny ? (
          <TransactionsList
            items={result.items}
            showPortfolio={multiPortfolio}
            paging={{ page: result.page, totalPages: result.totalPages, total: result.total, perPage, groups, q }}
          />
        ) : (
          <EmptyState icon={<ArrowLeftRight className="h-6 w-6" />} title="Nenhuma operação" description="Suas compras, vendas, proventos e movimentações aparecerão aqui." />
        )}
      </Card>
    </PrivacyScope>
  );
}
