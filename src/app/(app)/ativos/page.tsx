import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Coins } from "lucide-react";
import Link from "next/link";
import { ArrowDown, ArrowUp } from "lucide-react";
import type { Asset, AssetClass, AssetFundamentals, PriceQuote } from "@prisma/client";
import { AssetRowActions, NewFixedIncomeButton, NewManualAssetButton } from "@/components/assets/asset-dialogs";
import { AssetsViewToggle } from "@/components/assets/assets-view-toggle";
import { IndicatorValue } from "@/components/assets/indicator-value";
import { Card, CardHeader } from "@/components/ui/card";
import { AssetAvatar, Delta, EmptyState, PageHeader } from "@/components/ui/misc";
import { ASSET_CLASS_COLOR, ASSET_CLASS_LABEL, ASSET_CLASSES, RATE_INDEX_LABEL } from "@/lib/constants";
import { prisma } from "@/lib/db";
import { date, dateTime, percent, price } from "@/lib/format";
import { INDICATOR_LABEL, INDICATORS_BY_CLASS, appliesTo, compareIndicator, effectiveIndicator, type EffectiveIndicator, type Indicator } from "@/lib/fundamentals";
import { ASSETS_VIEW_COOKIE, parseAssetsView } from "@/lib/privacy";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Ativos" };

type AssetItem = Asset & { quote: PriceQuote | null; fundamentals: AssetFundamentals | null; _count: { transactions: number } };

const IND_KEYS: Indicator[] = ["pe", "pb", "dy"];
type SortKey = "ticker" | Indicator;
type Dir = "asc" | "desc";

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/** Indicadores efetivos (manual prevalece) dos que se aplicam à classe. */
function indicatorsOf(a: AssetItem): Record<Indicator, EffectiveIndicator | null> {
  const f = a.fundamentals;
  const one = (k: Indicator) =>
    appliesTo(a.assetClass, k) && f ? effectiveIndicator(num(f[`${k}Auto`]), f.autoFetchedAt, num(f[`${k}Manual`]), f.manualUpdatedAt) : null;
  return { pe: one("pe"), pb: one("pb"), dy: one("dy") };
}

function parseSort(sp: Record<string, string | string[] | undefined>): { key: SortKey; dir: Dir } {
  const o = Array.isArray(sp.ordem) ? sp.ordem[0] : sp.ordem;
  const d = Array.isArray(sp.dir) ? sp.dir[0] : sp.dir;
  const key: SortKey = o === "pe" || o === "pb" || o === "dy" ? o : "ticker";
  const dir: Dir = d === "asc" || d === "desc" ? d : key === "ticker" ? "asc" : "desc";
  return { key, dir };
}

/** Cabeçalho ordenável (link que alterna a direção). */
function SortHeader({ k, label, sort, className }: { k: SortKey; label: string; sort: { key: SortKey; dir: Dir }; className?: string }) {
  const active = sort.key === k;
  const nextDir: Dir = active ? (sort.dir === "asc" ? "desc" : "asc") : k === "ticker" ? "asc" : "desc";
  const Icon = sort.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <Link
      href={k === "ticker" && nextDir === "asc" ? "/ativos" : `/ativos?ordem=${k}&dir=${nextDir}`}
      scroll={false}
      aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
      className={`inline-flex items-center gap-0.5 hover:text-foreground ${active ? "text-foreground" : ""} ${className ?? ""}`}
    >
      {label}
      {active && <Icon className="h-3 w-3" aria-hidden />}
    </Link>
  );
}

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
        cnpj: a.cnpj,
        indicators: Object.fromEntries(
          IND_KEYS.map((k) => [k, { auto: num(a.fundamentals?.[`${k}Auto`]), manual: num(a.fundamentals?.[`${k}Manual`]) }]),
        ) as Record<Indicator, { auto: number | null; manual: number | null }>,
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

export default async function AssetsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const sort = parseSort(await searchParams);
  const view = parseAssetsView((await cookies()).get(ASSETS_VIEW_COOKIE)?.value);
  const assets = await prisma.asset.findMany({
    where: { userId: user.id },
    include: { quote: true, fundamentals: true, _count: { select: { transactions: true } } },
    orderBy: { ticker: "asc" },
  });

  const inds = new Map(assets.map((a) => [a.id, indicatorsOf(a)]));
  const sortItems = (items: AssetItem[]) =>
    sort.key === "ticker"
      ? sort.dir === "asc"
        ? items
        : [...items].reverse()
      : [...items].sort(
          (x, y) =>
            compareIndicator(inds.get(x.id)![sort.key as Indicator]?.value ?? null, inds.get(y.id)![sort.key as Indicator]?.value ?? null, sort.dir) ||
            x.ticker.localeCompare(y.ticker),
        );
  const groups = ASSET_CLASSES.map((c) => ({ c, items: sortItems(assets.filter((a) => a.assetClass === c)) })).filter((g) => g.items.length);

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
                          {INDICATORS_BY_CLASS[a.assetClass].length > 0 && (
                            <dl className="mt-3 flex gap-4 text-xs">
                              {INDICATORS_BY_CLASS[a.assetClass].map((k) => (
                                <div key={k}>
                                  <dt className="text-muted-foreground">{INDICATOR_LABEL[k]}</dt>
                                  <dd className="font-medium">
                                    <IndicatorValue ind={inds.get(a.id)![k]} kind={k} />
                                  </dd>
                                </div>
                              ))}
                            </dl>
                          )}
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
              <div className="mt-3 flex items-center gap-3 border-t px-4 py-2 text-[11px] font-medium text-muted-foreground sm:px-5">
                <SortHeader k="ticker" label="Ativo" sort={sort} className="flex-1" />
                {INDICATORS_BY_CLASS[c].length > 0 &&
                  IND_KEYS.map((k) => (
                    <span key={k} className="hidden w-16 justify-end text-right md:flex">
                      {appliesTo(c, k) && <SortHeader k={k} label={INDICATOR_LABEL[k]} sort={sort} />}
                    </span>
                  ))}
                <span className="hidden w-28 text-right sm:block">Cotação</span>
                <span className="w-[72px]" aria-hidden />
              </div>
              <ul className="divide-y border-t">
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
                      {INDICATORS_BY_CLASS[c].length > 0 &&
                        IND_KEYS.map((k) => (
                          <span key={k} className="hidden w-16 text-right text-sm md:block">
                            {appliesTo(c, k) && <IndicatorValue ind={inds.get(a.id)![k]} kind={k} />}
                          </span>
                        ))}
                      <div className="hidden w-28 text-right sm:block">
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
