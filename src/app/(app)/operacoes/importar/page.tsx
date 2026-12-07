import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeft } from "lucide-react";
import { ImportWizard, PastImports } from "@/components/import/import-wizard";
import { buttonClasses } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/misc";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { listImportBatches } from "@/server/import";

export const metadata: Metadata = { title: "Importar da B3" };

export default async function ImportPage({ searchParams }: { searchParams: Promise<{ carteira?: string }> }) {
  const user = await requireUser();
  const { carteira } = await searchParams;
  const [portfolios, batches] = await Promise.all([
    prisma.portfolio.findMany({ where: { userId: user.id }, select: { id: true, name: true }, orderBy: { createdAt: "asc" } }),
    listImportBatches(user.id),
  ]);
  const initialPortfolio = portfolios.find((p) => p.id === carteira)?.id ?? portfolios[0]?.id ?? "";

  return (
    <>
      <PageHeader
        title="Importar da B3"
        description="Relatórios “Negociação” e “Proventos Recebidos” da Área do Investidor B3, sem duplicar ativos ou lançamentos."
        actions={
          <Link href="/operacoes" className={buttonClasses("outline")}>
            <ArrowLeft className="h-4 w-4" /> Operações
          </Link>
        }
      />
      <div className="space-y-4 sm:space-y-6">
        <ImportWizard portfolios={portfolios} initialPortfolioId={initialPortfolio} />
        <PastImports
          batches={batches.map((b) => ({
            id: b.id,
            source: b.source,
            fileName: b.fileName,
            portfolio: b.portfolio.name,
            createdAt: b.createdAt.toISOString(),
            imported: b.imported,
            skipped: b.skipped,
            depositsCreated: b.depositsCreated,
          }))}
        />
      </div>
    </>
  );
}
