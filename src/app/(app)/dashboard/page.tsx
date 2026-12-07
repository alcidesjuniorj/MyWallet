import Link from "next/link";
import type { Metadata } from "next";
import { ChevronRight, Plus } from "lucide-react";
import { EvolutionChart } from "@/components/charts/evolution-chart";
import { IncomeBars } from "@/components/charts/income-bars";
import { PositionsTable } from "@/components/portfolio/positions-table";
import { Sensitive } from "@/components/privacy/privacy";
import { QuoteRefresher } from "@/components/portfolio/quote-refresher";
import { BrokerAllocationCard, CashCard, ClassAllocationCard, MoversCard, Onboarding } from "@/components/portfolio/sections";
import { StatCards } from "@/components/portfolio/stat-cards";
import { TransactionsList } from "@/components/portfolio/transactions-list";
import { buttonClasses } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/misc";
import { prisma } from "@/lib/db";
import { money } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { listTransactions } from "@/server/queries/lists";
import { getPortfolioView } from "@/server/queries/portfolio-view";

export const metadata: Metadata = { title: "Visão geral" };

export default async function DashboardPage() {
  const user = await requireUser();
  const [view, portfolios, accounts, recent] = await Promise.all([
    getPortfolioView(user.id),
    prisma.portfolio.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" } }),
    prisma.brokerAccount.findMany({ where: { userId: user.id }, select: { id: true }, orderBy: { createdAt: "asc" } }),
    listTransactions(user.id, { take: 6 }),
  ]);

  const firstName = user.name.split(" ")[0];
  const onboarding = accounts.length === 0 || portfolios.length === 0 || view.txCount === 0;

  return (
    <>
      <PageHeader
        title={`Olá, ${firstName}`}
        description="Resumo consolidado de todas as suas carteiras."
        actions={
          <>
            {view.positions.length > 0 && <QuoteRefresher lastQuoteAt={view.lastQuoteAt} hasAssets />}
            <Link href="/operacoes/nova" className={buttonClasses("primary", "md", "hidden sm:inline-flex lg:hidden")}>
              <Plus className="h-4 w-4" /> Nova operação
            </Link>
          </>
        }
      />

      {onboarding && (
        <div className="mb-6">
          <Onboarding hasBroker={accounts.length > 0} hasPortfolio={portfolios.length > 0} hasTx={view.txCount > 0} />
        </div>
      )}

      {view.txCount > 0 && (
        <div className="space-y-4 sm:space-y-6">
          <StatCards totals={view.totals} />

          <div className="grid gap-4 sm:gap-6 lg:grid-cols-3">
            <Card className="lg:col-span-2" privacyId="evolucao">
              <CardHeader title="Evolução patrimonial" description="Últimos 24 meses" privacy />
              <CardBody>
                <EvolutionChart rows={view.evolution} height={340} />
              </CardBody>
            </Card>
            <ClassAllocationCard view={view} />
          </div>

          <div className="grid gap-4 sm:gap-6 lg:grid-cols-3">
            <Card className="lg:col-span-2" privacyId="proventos">
              <CardHeader
                title="Proventos recebidos"
                description={
                  <>
                    Últimos 12 meses · <Sensitive>{money(view.totals.income12m)}</Sensitive>
                  </>
                }
                privacy
              />
              <CardBody>
                <IncomeBars rows={view.incomeMonthly} />
              </CardBody>
            </Card>
            <BrokerAllocationCard view={view} brokerOrder={accounts.map((a) => a.id)} />
          </div>

          <Card privacyId="posicoes">
            <CardHeader title="Posições consolidadas" description="Clique em um ativo para ver a posição por corretora" privacy />
            <div className="pt-3">
              <PositionsTable rows={view.positions} />
            </div>
          </Card>

          <div className="grid gap-4 sm:gap-6 lg:grid-cols-3">
            <Card className="lg:col-span-2" privacyId="operacoes">
              <CardHeader
                title="Últimas operações"
                privacy
                action={
                  <Link href="/operacoes" className="flex items-center text-xs font-medium text-primary hover:underline">
                    Ver todas <ChevronRight className="h-3.5 w-3.5" />
                  </Link>
                }
              />
              <div className="pt-3">
                <TransactionsList items={recent} showPortfolio={portfolios.length > 1} />
              </div>
            </Card>
            <div className="space-y-4 sm:space-y-6">
              <CashCard view={view} />
              <MoversCard view={view} />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
