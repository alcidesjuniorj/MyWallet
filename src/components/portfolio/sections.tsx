import Link from "next/link";
import { Building2, Check, Plus, Wallet } from "lucide-react";
import type { AssetClass } from "@prisma/client";
import { AllocationDonut } from "@/components/charts/allocation-donut";
import { Sensitive } from "@/components/privacy/privacy";
import { buttonClasses } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { AssetAvatar, Delta, EmptyState } from "@/components/ui/misc";
import { ASSET_CLASS_COLOR, ASSET_CLASS_LABEL, seriesColor } from "@/lib/constants";
import { money } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { PortfolioView } from "@/server/queries/portfolio-view";

export function ClassAllocationCard({
  view,
  targets,
}: {
  view: PortfolioView;
  targets?: Partial<Record<AssetClass, number>> | null;
}) {
  return (
    <Card privacyId="alocacao-classe">
      <CardHeader title="Alocação por classe" description={targets ? "Atual x meta" : "Valor de mercado"} privacy />
      <CardBody>
        {view.byClass.length ? (
          <AllocationDonut
            data={view.byClass.map((s) => ({
              key: s.key,
              label: ASSET_CLASS_LABEL[s.key as AssetClass],
              value: s.value,
              weight: s.weight,
              color: ASSET_CLASS_COLOR[s.key as AssetClass],
              target: targets ? (targets[s.key as AssetClass] ?? 0) : null,
            }))}
          />
        ) : (
          <p className="py-10 text-center text-sm text-muted-foreground">Sem posições.</p>
        )}
      </CardBody>
    </Card>
  );
}

export function BrokerAllocationCard({ view, brokerOrder }: { view: PortfolioView; brokerOrder: string[] }) {
  return (
    <Card privacyId="alocacao-corretora">
      <CardHeader title="Por corretora" description="Posições a valor de mercado" privacy />
      <CardBody>
        {view.byBroker.length ? (
          <AllocationDonut
            data={view.byBroker.map((s) => ({
              ...s,
              color: seriesColor(Math.max(0, brokerOrder.indexOf(s.key))),
            }))}
          />
        ) : (
          <p className="py-10 text-center text-sm text-muted-foreground">Sem posições.</p>
        )}
      </CardBody>
    </Card>
  );
}

export function CashCard({ view }: { view: PortfolioView }) {
  return (
    <Card privacyId="saldo">
      <CardHeader
        title="Saldo para investir"
        description="Por corretora"
        privacy
        action={
          <Link href="/operacoes/nova?type=DEPOSIT" className="text-xs font-medium text-primary hover:underline">
            + Depósito
          </Link>
        }
      />
      <CardBody className="pt-3">
        {view.cash.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Nenhum saldo registrado.</p>
        ) : (
          <ul className="space-y-2">
            {view.cash.map((c) => (
              <li key={`${c.brokerAccountId}-${c.currency}`} className="flex items-center gap-3 rounded-xl bg-muted/50 px-3 py-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-card text-muted-foreground">
                  <Building2 className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{c.name}</span>
                <span className={cn("num text-sm font-semibold", c.balance < 0 && "text-negative")}><Sensitive>{money(c.balance, c.currency)}</Sensitive></span>
              </li>
            ))}
            <li className="flex justify-between px-1 pt-1 text-sm">
              <span className="text-muted-foreground">Total (R$)</span>
              <span className="num font-semibold"><Sensitive>{money(view.totals.cash)}</Sensitive></span>
            </li>
          </ul>
        )}
        {view.cash.some((c) => c.balance < 0) && (
          <p className="mt-3 text-xs text-muted-foreground">
            Saldo negativo indica compras sem depósito correspondente. Lance um depósito para conciliar.
          </p>
        )}
      </CardBody>
    </Card>
  );
}

export function MoversCard({ view }: { view: PortfolioView }) {
  const movers = view.positions
    .filter((p) => p.changePercent !== null)
    .sort((a, b) => Math.abs(b.changePercent!) - Math.abs(a.changePercent!))
    .slice(0, 5);
  return (
    <Card>
      <CardHeader title="Destaques do dia" description="Maiores variações na sua carteira" />
      <CardBody className="pt-3">
        {movers.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Sem cotações ainda.</p>
        ) : (
          <ul className="space-y-1">
            {movers.map((p) => (
              <li key={p.assetId} className="flex items-center gap-3 rounded-xl px-1 py-1.5">
                <AssetAvatar ticker={p.ticker} assetClass={p.assetClass} size={32} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{p.ticker}</p>
                  <p className="truncate text-xs text-muted-foreground">{p.name}</p>
                </div>
                <Delta value={p.changePercent} className="text-sm" />
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}

export function Onboarding({ hasBroker, hasPortfolio, hasTx }: { hasBroker: boolean; hasPortfolio: boolean; hasTx: boolean }) {
  const steps = [
    { done: hasBroker, title: "Vincule suas corretoras", text: "Informe em quais corretoras você tem conta.", href: "/corretoras", cta: "Vincular corretora" },
    { done: hasPortfolio, title: "Crie uma carteira", text: "Agrupe seus ativos como preferir: aposentadoria, dividendos, cripto…", href: "/carteiras?nova=1", cta: "Criar carteira" },
    { done: hasTx, title: "Lance sua primeira operação", text: "Compras, vendas, proventos, aluguéis e depósitos.", href: "/operacoes/nova", cta: "Nova operação" },
  ];
  const next = steps.findIndex((s) => !s.done);
  return (
    <Card className="overflow-hidden">
      <div className="bg-gradient-to-br from-primary-soft to-transparent p-5 sm:p-6">
        <EmptyState
          className="items-start px-0 py-0 text-left"
          icon={<Wallet className="h-6 w-6" />}
          title="Vamos montar sua carteira"
          description="Três passos e seu patrimônio aparece aqui, com preço médio, rentabilidade e proventos calculados."
        />
      </div>
      <ol className="divide-y">
        {steps.map((s, i) => (
          <li key={s.title} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:px-6">
            <span
              className={cn(
                "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold",
                s.done ? "bg-positive-soft text-positive" : i === next ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
              )}
            >
              {s.done ? <Check className="h-4 w-4" /> : i + 1}
            </span>
            <div className="flex-1">
              <p className={cn("text-sm font-medium", s.done && "text-muted-foreground line-through")}>{s.title}</p>
              <p className="text-xs text-muted-foreground">{s.text}</p>
            </div>
            {!s.done && (
              <Link href={s.href} className={buttonClasses(i === next ? "primary" : "outline", "sm")}>
                <Plus className="h-3.5 w-3.5" /> {s.cta}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </Card>
  );
}
