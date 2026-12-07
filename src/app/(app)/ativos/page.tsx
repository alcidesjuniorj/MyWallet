import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Coins } from "lucide-react";
import type { Asset, AssetClass, PriceQuote } from "@prisma/client";
import { AssetRowActions, NewFixedIncomeButton, NewManualAssetButton } from "@/components/assets/asset-dialogs";
import { AssetsViewToggle } from "@/components/assets/assets-view-toggle";
import { Card, CardHeader } from "@/components/ui/card";
import { AssetAvatar, Delta, EmptyState, PageHeader } from "@/components/ui/misc";
import { ASSET_CLASS_COLOR, ASSET_CLASS_LABEL, ASSET_CLASSES, RATE_INDEX_LABEL } from "@/lib/constants";
import { prisma } from "@/lib/db";
import { date, dateTime, percent, price } from "@/lib/format";
import { ASSETS_VIEW_COOKIE, parseAssetsView } from "@/lib/privacy";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Ativos" };

type AssetItem = Asset & { quote: PriceQuote | null; _count: { transactions: number } };

/** Descrição da renda fixa: taxa, indexador e vencimento. */
function fixedIncomeInfo(a: AssetItem) {
  if (a.assetClass !== "FIXED_INCOME" || !a.rateIndex) return null;
  const rate =
    a.rateIndex === "PRE"
      ? `${percent(a.rate)} a.a.`
      : a.rateIndex === "IPCA"
        ? `IPCA + ${percent(a.rate)}`
        : `${percent(a.rate, { digits: 0 })} ${RATE_INDEX_LABEL[a.rateIndex].replace("% ", "")}`;
  return a.maturity ? `${rate} · vence ${date(a.maturity)}` : rate;
}

function Actions({ a }: { a: AssetItem }) {
  return (
    <AssetRowActions
      canDelete={a._count.transactions === 0}
      asset={{
        id: a.id,
        ticker: a.ticker,
        name: a.name,
        assetClass: a.assetClass,
        currency: a.currency,
        quoteSource: a.quoteSource,
        externalId: a.externalId,
        issuer: a.issuer,
        rateIndex: a.rateIndex,
        rate: a.rate === null ? null : Number(a.rate),
        maturity: a.maturity?.toISOString() ?? null,
        manualPrice: a.manualPrice === null ? null : Number(a.manualPrice),
      }}
    />
  );
}

/** Cotação (ou marcação na curva / preço manual). */
function Quote({ a, size = "sm" }: { a: AssetItem; size?: "sm" | "lg" }) {
  const big = size === "lg";
  if (a.assetClass === "FIXED_INCOME") return <p className="text-xs text-muted-foreground">Marcação na curva</p>;
  if (a.quote)
    return (
      <>
        <p className={big ? "num text-xl font-semibold tracking-tight" : "num text-sm font-medium"}>{price(a.quote.price, a.currency)}</p>
        <p className="text-[11px] text-muted-foreground">
          {a.quote.changePercent !== null && <Delta value={Number(a.quote.changePercent)} icon={false} className="mr-1" />}
          {dateTime(a.quote.fetchedAt)}
        </p>
      </>
    );
  if (a.manualPrice)
    return (
      <p className={big ? "num text-xl font-semibold tracking-tight" : "num text-sm font-medium"}>
        {price(a.manualPrice, a.currency)} <span className="text-[11px] font-normal text-muted-foreground">manual</span>
      </p>
    );
  return <p className="text-xs text-muted-foreground">Sem cotação</p>;
}

function GroupTitle({ c }: { c: AssetClass }) {
  return (
    <span className="flex items-center gap-2">
      <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: ASSET_CLASS_COLOR[c] }} />
      {ASSET_CLASS_LABEL[c]}
    </span>
  );
}

export default async function AssetsPage() {
  const user = await requireUser();
  const view = parseAssetsView((await cookies()).get(ASSETS_VIEW_COOKIE)?.value);
  const assets = await prisma.asset.findMany({
    where: { userId: user.id },
    include: { quote: true, _count: { select: { transactions: true } } },
    orderBy: { ticker: "asc" },
  });

  const groups = ASSET_CLASSES.map((c) => ({ c, items: assets.filter((a) => a.assetClass === c) })).filter((g) => g.items.length);

  return (
    <>
      <PageHeader
        title="Ativos"
        description="Catálogo dos seus ativos. Ações, FIIs, stocks e cripto são cadastrados automaticamente ao lançar uma operação."
        actions={
          <>
            {assets.length > 0 && <AssetsViewToggle view={view} />}
            <NewManualAssetButton />
            <NewFixedIncomeButton />
          </>
        }
      />
      {assets.length === 0 ? (
        <Card>
          <EmptyState icon={<Coins className="h-6 w-6" />} title="Nenhum ativo cadastrado" description="Busque o ativo direto na tela de nova operação, ou cadastre um título de renda fixa." />
        </Card>
      ) : view === "cards" ? (
        <div className="space-y-6 sm:space-y-8">
          {groups.map(({ c, items }) => (
            <section key={c} aria-label={ASSET_CLASS_LABEL[c]}>
              <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold tracking-tight">
                <GroupTitle c={c} />
                <span className="text-xs font-normal text-muted-foreground">· {items.length} ativo(s)</span>
              </h2>
              <ul className="grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
                {items.map((a) => {
                  const info = fixedIncomeInfo(a);
                  return (
                    <li key={a.id}>
                      <Card className="relative flex h-full flex-col overflow-hidden p-4">
                        <span className="absolute inset-x-0 top-0 h-1" style={{ background: ASSET_CLASS_COLOR[a.assetClass] }} aria-hidden />
                        <div className="flex items-start gap-3">
                          <AssetAvatar ticker={a.ticker} assetClass={a.assetClass} size={44} />
                          <div className="min-w-0 flex-1">
                            <p className="font-semibold">{a.ticker}</p>
                            <p className="line-clamp-2 text-xs text-muted-foreground" title={a.name}>
                              {a.name}
                            </p>
                          </div>
                          <div className="-mt-1 -mr-2">
                            <Actions a={a} />
                          </div>
                        </div>
                        <div className="mt-4 flex-1">
                          {info && <p className="mb-1 text-sm font-medium">{info}</p>}
                          <Quote a={a} size="lg" />
                        </div>
                        <div className="mt-4 flex items-center justify-between border-t pt-3 text-[11px] text-muted-foreground">
                          <span>{a.currency === "USD" ? "US$" : "R$"} · {a.quoteSource === "MANUAL" ? "preço manual" : a.quoteSource === "FIXED_INCOME" ? "curva" : a.quoteSource.toLowerCase()}</span>
                          <span>
                            {a._count.transactions} {a._count.transactions === 1 ? "operação" : "operações"}
                          </span>
                        </div>
                      </Card>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <div className="space-y-4 sm:space-y-6">
          {groups.map(({ c, items }) => (
            <Card key={c}>
              <CardHeader title={<GroupTitle c={c} />} description={`${items.length} ativo(s)`} />
              <ul className="mt-3 divide-y border-t">
                {items.map((a) => {
                  const info = fixedIncomeInfo(a);
                  return (
                    <li key={a.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                      <AssetAvatar ticker={a.ticker} assetClass={a.assetClass} />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold">{a.ticker}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {a.name}
                          {info && ` · ${info}`}
                        </p>
                      </div>
                      <div className="hidden text-right sm:block">
                        <Quote a={a} />
                      </div>
                      <Actions a={a} />
                    </li>
                  );
                })}
              </ul>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
