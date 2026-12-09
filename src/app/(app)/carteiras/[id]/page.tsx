import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft, Plus, Upload } from "lucide-react";
import type { AssetClass } from "@prisma/client";
import { EvolutionChart } from "@/components/charts/evolution-chart";
import { IncomeBars } from "@/components/charts/income-bars";
import { PortfolioFormButton, type PortfolioFormValue } from "@/components/portfolio/portfolio-form";
import { PositionsTable } from "@/components/portfolio/positions-table";
import { QuoteRefresher } from "@/components/portfolio/quote-refresher";
import { Sensitive } from "@/components/privacy/privacy";
import { BrokerAllocationCard, CashCard, ClassAllocationCard } from "@/components/portfolio/sections";
import { StatCards } from "@/components/portfolio/stat-cards";
import { TransactionsList } from "@/components/portfolio/transactions-list";
import { buttonClasses } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { AssetAvatar, Delta, EmptyState } from "@/components/ui/misc";
import { ASSET_CLASS_COLOR, ASSET_CLASS_LABEL } from "@/lib/constants";
import { prisma } from "@/lib/db";
import { INCOME_TYPES } from "@/lib/finance/types";
import { money, percent } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { cn } from "@/lib/utils";
import { listTransactions } from "@/server/queries/lists";
import { getPortfolioView } from "@/server/queries/portfolio-view";

const TABS = [
  { key: "posicao", label: "Posição" },
  { key: "operacoes", label: "Operações" },
  { key: "proventos", label: "Proventos" },
  { key: "saldo", label: "Saldo" },
  { key: "alocacao", label: "Alocação" },
] as const;
type Tab = (typeof TABS)[number]["key"];

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const p = await prisma.portfolio.findUnique({ where: { id }, select: { name: true } });
  return { title: p?.name ?? "Carteira" };
}

export default async function PortfolioPage({ params, searchParams }: Props) {
  const user = await requireUser();
  const { id } = await params;
  const { tab: rawTab } = await searchParams;
  const tab: Tab = (TABS.find((t) => t.key === rawTab)?.key ?? "posicao") as Tab;

  const portfolio = await prisma.portfolio.findFirst({ where: { id, userId: user.id } });
  if (!portfolio) notFound();

  const [view, txs, accounts] = await Promise.all([
    getPortfolioView(user.id, id),
    listTransactions(user.id, { portfolioId: id }),
    prisma.brokerAccount.findMany({ where: { userId: user.id }, select: { id: true }, orderBy: { createdAt: "asc" } }),
  ]);
  const targets = (portfolio.targetAllocation as Partial<Record<AssetClass, number>> | null) ?? null;
  const formValue: PortfolioFormValue = {
    id: portfolio.id,
    name: portfolio.name,
    description: portfolio.description,
    color: portfolio.color,
    targetAllocation: targets,
  };

  return (
    <>
      <div className="mb-5 sm:mb-6">
        <Link href="/carteiras" className="mb-3 inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-3.5 w-3.5" /> Carteiras
        </Link>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <span className="h-10 w-1.5 shrink-0 rounded-full" style={{ background: portfolio.color }} />
            <div className="min-w-0">
              <h1 className="truncate text-xl font-semibold tracking-tight sm:text-2xl">{portfolio.name}</h1>
              {portfolio.description && <p className="truncate text-sm text-muted-foreground">{portfolio.description}</p>}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <QuoteRefresher lastQuoteAt={view.lastQuoteAt} hasAssets={view.positions.length > 0} />
            <PortfolioFormButton portfolio={formValue} />
            <Link href={`/operacoes/nova?portfolio=${id}`} className={buttonClasses("primary")}>
              <Plus className="h-4 w-4" /> Operação
            </Link>
          </div>
        </div>
      </div>

      {view.txCount === 0 ? (
        <Card>
          <EmptyState
            icon={<Plus className="h-6 w-6" />}
            title="Carteira vazia"
            description="Lance um depósito na corretora e sua primeira compra para começar a acompanhar esta carteira."
            action={
              <Link href={`/operacoes/nova?portfolio=${id}`} className={buttonClasses("primary")}>
                Lançar operação
              </Link>
            }
          />
        </Card>
      ) : (
        <div className="space-y-4 sm:space-y-6">
          <StatCards totals={view.totals} />

          <nav className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0" aria-label="Seções da carteira">
            <div className="inline-flex gap-1 rounded-xl bg-muted p-1">
              {TABS.map((t) => (
                <Link
                  key={t.key}
                  href={`?tab=${t.key}`}
                  scroll={false}
                  aria-current={tab === t.key ? "page" : undefined}
                  className={cn(
                    "rounded-lg px-3.5 py-1.5 text-sm font-medium whitespace-nowrap transition-colors",
                    tab === t.key ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t.label}
                </Link>
              ))}
            </div>
          </nav>

          {tab === "posicao" && (
            <>
              <Card privacyId="posicoes">
                <CardHeader title="Ativos em carteira" description={`${view.positions.length} posição(ões) abertas`} privacy />
                <div className="pt-3">
                  {view.positions.length ? <PositionsTable rows={view.positions} portfolioId={id} /> : <p className="px-5 pb-8 text-sm text-muted-foreground">Nenhuma posição aberta.</p>}
                </div>
              </Card>
              {view.closedPositions.length > 0 && (
                <Card privacyId="encerradas">
                  <CardHeader title="Posições encerradas" description="Lucro realizado e proventos de ativos já vendidos" privacy />
                  <CardBody>
                    <ul className="divide-y">
                      {view.closedPositions.map((p) => (
                        <li key={p.assetId} className="flex items-center gap-3 py-2.5">
                          <AssetAvatar ticker={p.ticker} assetClass={p.assetClass} size={32} />
                          <span className="flex-1 text-sm font-medium">{p.ticker}</span>
                          <span className="text-xs text-muted-foreground">Realizado</span>
                          <Delta value={p.realizedBase} kind="money" className="text-sm" />
                        </li>
                      ))}
                    </ul>
                  </CardBody>
                </Card>
              )}
            </>
          )}

          {tab === "operacoes" && (
            <Card privacyId="operacoes">
              <CardHeader title="Extrato de operações" description={`${txs.length} lançamento(s)`} privacy />
              <div className="pt-3">
                <TransactionsList items={txs} />
              </div>
            </Card>
          )}

          {tab === "proventos" && (
            <div className="grid gap-4 sm:gap-6 lg:grid-cols-3">
              <Card className="lg:col-span-2" privacyId="proventos">
                <CardHeader
                  title="Proventos por mês"
                  description={
                    <>
                      Últimos 12 meses · <Sensitive>{money(view.totals.income12m)}</Sensitive>
                    </>
                  }
                  privacy
                />
                <CardBody>
                  <IncomeBars rows={view.incomeMonthly} height={280} />
                </CardBody>
              </Card>
              <Card privacyId="proventos-ativo">
                <CardHeader title="Por ativo" description="Total recebido (líquido)" privacy />
                <CardBody className="pt-3">
                  <ul className="space-y-1">
                    {[...view.positions, ...view.closedPositions]
                      .filter((p) => p.incomeBase > 0)
                      .sort((a, b) => b.incomeBase - a.incomeBase)
                      .map((p) => (
                        <li key={p.assetId} className="flex items-center gap-3 py-1.5">
                          <AssetAvatar ticker={p.ticker} assetClass={p.assetClass} size={30} />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium">{p.ticker}</p>
                            {p.costBase > 0 && <p className="text-[11px] text-muted-foreground">YoC {percent((p.incomeBase / p.costBase) * 100)}</p>}
                          </div>
                          <span className="num text-sm font-semibold">
                            <Sensitive>{money(p.incomeBase)}</Sensitive>
                          </span>
                        </li>
                      ))}
                  </ul>
                  <p className="mt-3 border-t pt-3 text-xs text-muted-foreground">
                    Total histórico:{" "}
                    <span className="num font-medium text-foreground">
                      <Sensitive>{money(view.totals.income)}</Sensitive>
                    </span>
                  </p>
                </CardBody>
              </Card>
              <Card className="lg:col-span-3" privacyId="operacoes">
                <CardHeader
                  title="Lançamentos de proventos"
                  privacy
                  action={
                    <Link href={`/operacoes/importar?carteira=${portfolio.id}`} className={buttonClasses("outline", "sm")}>
                      <Upload className="h-3.5 w-3.5" /> Importar da B3
                    </Link>
                  }
                />
                <div className="pt-3">
                  <TransactionsList items={txs.filter((t) => INCOME_TYPES.includes(t.type))} />
                </div>
              </Card>
            </div>
          )}

          {tab === "saldo" && (
            <div className="grid gap-4 sm:gap-6 lg:grid-cols-3">
              <CashCard view={view} />
              <Card className="lg:col-span-2" privacyId="operacoes">
                <CardHeader title="Movimentações de saldo" description="Depósitos e saques" privacy />
                <div className="pt-3">
                  <TransactionsList items={txs.filter((t) => t.type === "DEPOSIT" || t.type === "WITHDRAW")} />
                </div>
              </Card>
            </div>
          )}

          {tab === "alocacao" && (
            <>
              <div className="grid gap-4 sm:gap-6 lg:grid-cols-2">
                <ClassAllocationCard view={view} targets={targets} />
                <BrokerAllocationCard view={view} brokerOrder={accounts.map((a) => a.id)} />
              </div>
              {targets && <Rebalance view={view} targets={targets} />}
              <Card privacyId="evolucao">
                <CardHeader title="Evolução patrimonial" privacy />
                <CardBody>
                  <EvolutionChart rows={view.evolution} />
                </CardBody>
              </Card>
            </>
          )}
        </div>
      )}
    </>
  );
}

function Rebalance({ view, targets }: { view: Awaited<ReturnType<typeof getPortfolioView>>; targets: Partial<Record<AssetClass, number>> }) {
  const total = view.totals.marketValue + Math.max(0, view.totals.cash);
  const classes = new Set<AssetClass>([...(Object.keys(targets) as AssetClass[]), ...view.byClass.map((c) => c.key as AssetClass)]);
  const rows = [...classes].map((c) => {
    const current = view.byClass.find((b) => b.key === c)?.value ?? 0;
    const target = targets[c] ?? 0;
    const ideal = (total * target) / 100;
    return { c, current, currentPct: total ? (current / total) * 100 : 0, target, diff: ideal - current };
  });
  return (
    <Card privacyId="rebalanceamento">
      <CardHeader
        title="Rebalanceamento"
        description="Quanto aportar (ou reduzir) em cada classe para atingir a meta, considerando o saldo disponível"
        privacy
      />
      <CardBody>
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.c} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1.5 sm:grid-cols-[180px_1fr_140px]">
              <span className="flex items-center gap-2 text-sm font-medium">
                <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: ASSET_CLASS_COLOR[r.c] }} />
                {ASSET_CLASS_LABEL[r.c]}
              </span>
              <div className="relative col-span-2 h-2 rounded-full bg-muted sm:col-span-1 sm:row-start-1 sm:col-start-2">
                <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.min(100, r.currentPct)}%`, background: ASSET_CLASS_COLOR[r.c] }} />
                <span className="absolute -top-1 -bottom-1 w-0.5 bg-foreground" style={{ left: `${Math.min(100, r.target)}%` }} title={`Meta ${r.target}%`} />
              </div>
              <span className="num row-start-1 text-right text-sm sm:col-start-3">
                <span className="text-xs text-muted-foreground">
                  {percent(r.currentPct, { digits: 1 })} / {percent(r.target, { digits: 0 })}
                </span>
                <br />
                <span className={cn("font-medium", r.diff >= 0 ? "text-positive" : "text-negative")}>
                  {r.diff >= 0 ? "Aportar " : "Reduzir "}
                  <Sensitive>{money(Math.abs(r.diff))}</Sensitive>
                </span>
              </span>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}
