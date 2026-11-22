import type { Metadata } from "next";
import { Coins } from "lucide-react";
import type { AssetClass } from "@prisma/client";
import { AssetRowActions, NewFixedIncomeButton, NewManualAssetButton } from "@/components/assets/asset-dialogs";
import { Card, CardHeader } from "@/components/ui/card";
import { AssetAvatar, Delta, EmptyState, PageHeader } from "@/components/ui/misc";
import { ASSET_CLASS_COLOR, ASSET_CLASS_LABEL, ASSET_CLASSES, RATE_INDEX_LABEL } from "@/lib/constants";
import { prisma } from "@/lib/db";
import { date, dateTime, percent, price } from "@/lib/format";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Ativos" };

export default async function AssetsPage() {
  const user = await requireUser();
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
            <NewManualAssetButton />
            <NewFixedIncomeButton />
          </>
        }
      />
      {assets.length === 0 ? (
        <Card>
          <EmptyState icon={<Coins className="h-6 w-6" />} title="Nenhum ativo cadastrado" description="Busque o ativo direto na tela de nova operação, ou cadastre um título de renda fixa." />
        </Card>
      ) : (
        <div className="space-y-4 sm:space-y-6">
          {groups.map(({ c, items }) => (
            <Card key={c}>
              <CardHeader
                title={
                  <span className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: ASSET_CLASS_COLOR[c as AssetClass] }} />
                    {ASSET_CLASS_LABEL[c as AssetClass]}
                  </span>
                }
                description={`${items.length} ativo(s)`}
              />
              <ul className="mt-3 divide-y border-t">
                {items.map((a) => (
                  <li key={a.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                    <AssetAvatar ticker={a.ticker} assetClass={a.assetClass} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold">{a.ticker}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {a.name}
                        {a.assetClass === "FIXED_INCOME" && a.rateIndex && (
                          <>
                            {" · "}
                            {a.rateIndex === "PRE" ? `${percent(a.rate)} a.a.` : a.rateIndex === "IPCA" ? `IPCA + ${percent(a.rate)}` : `${percent(a.rate, { digits: 0 })} ${RATE_INDEX_LABEL[a.rateIndex].replace("% ", "")}`}
                            {a.maturity && ` · vence ${date(a.maturity)}`}
                          </>
                        )}
                      </p>
                    </div>
                    <div className="hidden text-right sm:block">
                      {a.assetClass === "FIXED_INCOME" ? (
                        <p className="text-xs text-muted-foreground">Marcação na curva</p>
                      ) : a.quote ? (
                        <>
                          <p className="num text-sm font-medium">{price(a.quote.price, a.currency)}</p>
                          <p className="text-[11px] text-muted-foreground">
                            {a.quote.changePercent !== null && <Delta value={Number(a.quote.changePercent)} icon={false} className="mr-1" />}
                            {dateTime(a.quote.fetchedAt)}
                          </p>
                        </>
                      ) : a.manualPrice ? (
                        <p className="num text-sm font-medium">
                          {price(a.manualPrice, a.currency)} <span className="text-[11px] text-muted-foreground">manual</span>
                        </p>
                      ) : (
                        <p className="text-xs text-muted-foreground">Sem cotação</p>
                      )}
                    </div>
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
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
