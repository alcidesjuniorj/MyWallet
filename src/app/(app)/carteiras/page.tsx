import Link from "next/link";
import type { Metadata } from "next";
import { Suspense } from "react";
import { ChevronRight, Wallet } from "lucide-react";
import { PortfolioFormButton } from "@/components/portfolio/portfolio-form";
import { BlockPrivacyToggle, PrivacyScope, Sensitive } from "@/components/privacy/privacy";
import { Card } from "@/components/ui/card";
import { Delta, EmptyState, PageHeader } from "@/components/ui/misc";
import { ASSET_CLASS_COLOR } from "@/lib/constants";
import { prisma } from "@/lib/db";
import { money } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { getPortfolioView } from "@/server/queries/portfolio-view";

export const metadata: Metadata = { title: "Carteiras" };

export default async function PortfoliosPage() {
  const user = await requireUser();
  const portfolios = await prisma.portfolio.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" } });
  const views = await Promise.all(portfolios.map((p) => getPortfolioView(user.id, p.id)));
  const grand = views.reduce((s, v) => s + v.totals.equity, 0);

  return (
    <PrivacyScope id="carteiras">
      <PageHeader
        title="Carteiras"
        description={
          portfolios.length ? (
            <>
              {portfolios.length} carteira(s) · <Sensitive>{money(grand)}</Sensitive> em patrimônio
            </>
          ) : (
            "Organize seus investimentos por objetivo."
          )
        }
        actions={
          <>
            {portfolios.length > 0 && <BlockPrivacyToggle className="m-0 p-2.5" />}
            <Suspense>
              <PortfolioFormButton autoOpen />
            </Suspense>
          </>
        }
      />

      {portfolios.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Wallet className="h-6 w-6" />}
            title="Nenhuma carteira ainda"
            description="Crie carteiras para separar objetivos — aposentadoria, renda passiva, reserva, cripto — e acompanhe cada uma."
          />
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {portfolios.map((p, i) => {
            const v = views[i];
            const share = grand ? (v.totals.equity / grand) * 100 : 0;
            return (
              <Link key={p.id} href={`/carteiras/${p.id}`} className="group">
                <Card className="relative h-full overflow-hidden p-5 transition hover:-translate-y-0.5 hover:shadow-md">
                  <span className="absolute inset-x-0 top-0 h-1" style={{ background: p.color }} />
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="truncate font-semibold">{p.name}</h2>
                      <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{p.description || `${v.positions.length} ativo(s)`}</p>
                    </div>
                    <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground transition group-hover:translate-x-0.5" />
                  </div>
                  <p className="num mt-4 text-2xl font-semibold tracking-tight">
                    <Sensitive>{money(v.totals.equity)}</Sensitive>
                  </p>
                  <div className="mt-1 flex items-center gap-2 text-xs">
                    <Delta value={v.totals.unrealizedPct} />
                    <span className="text-muted-foreground">· {share.toFixed(1)}% do total</span>
                  </div>
                  {/* barra de composição por classe */}
                  <div className="mt-4 flex h-2 gap-[2px] overflow-hidden rounded-full bg-muted" aria-hidden>
                    {v.byClass.map((c) => (
                      <span key={c.key} style={{ width: `${c.weight}%`, background: ASSET_CLASS_COLOR[c.key as keyof typeof ASSET_CLASS_COLOR] }} />
                    ))}
                  </div>
                  <div className="mt-4 grid grid-cols-3 gap-2 border-t pt-3 text-xs">
                    <div>
                      <p className="text-muted-foreground">Investido</p>
                      <p className="num font-medium">
                        <Sensitive mask="•••">{money(v.totals.invested, "BRL", { compact: true })}</Sensitive>
                      </p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Proventos</p>
                      <p className="num font-medium">
                        <Sensitive mask="•••">{money(v.totals.income, "BRL", { compact: true })}</Sensitive>
                      </p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Saldo</p>
                      <p className="num font-medium">
                        <Sensitive mask="•••">{money(v.totals.cash, "BRL", { compact: true })}</Sensitive>
                      </p>
                    </div>
                  </div>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </PrivacyScope>
  );
}
