import { BlockPrivacyToggle, PrivacyScope, Sensitive } from "@/components/privacy/privacy";
import { Card } from "@/components/ui/card";
import { Delta } from "@/components/ui/misc";
import { money, percent } from "@/lib/format";
import type { PortfolioView } from "@/server/queries/portfolio-view";

export function StatCards({ totals }: { totals: PortfolioView["totals"] }) {
  return (
    <PrivacyScope id="resumo">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="col-span-2 overflow-hidden p-4 sm:p-5 lg:col-span-1 lg:row-span-1 relative">
          <div className="pointer-events-none absolute -top-10 -right-10 h-32 w-32 rounded-full bg-primary/10 blur-2xl" />
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs font-medium text-muted-foreground">Patrimônio total</p>
            <BlockPrivacyToggle className="relative" />
          </div>
          <p className="num mt-1 text-2xl font-semibold tracking-tight sm:text-[28px]">
            <Sensitive>{money(totals.equity)}</Sensitive>
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-x-2 text-xs">
            <Delta value={totals.dayChange} kind="money" />
            <span className="text-muted-foreground">hoje</span>
            <Delta value={totals.dayChangePct} icon={false} className="text-xs" />
          </div>
        </Card>

        <Card className="p-4 sm:p-5">
          <p className="text-xs font-medium text-muted-foreground">Rentabilidade</p>
          <p className="mt-1">
            <Delta value={totals.unrealizedPct} className="text-lg sm:text-xl" />
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            <Delta value={totals.unrealized} kind="money" icon={false} className="text-xs" /> não realizado
          </p>
        </Card>

        <Card className="p-4 sm:p-5">
          <p className="text-xs font-medium text-muted-foreground">Proventos (12m)</p>
          <p className="num mt-1 text-lg font-semibold sm:text-xl">
            <Sensitive>{money(totals.income12m)}</Sensitive>
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Yield {percent(totals.invested ? (totals.income12m / totals.invested) * 100 : 0)} s/ custo
          </p>
        </Card>

        <Card className="col-span-2 p-4 sm:p-5 lg:col-span-1">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-1 lg:gap-2">
            <div>
              <p className="text-xs font-medium text-muted-foreground">Investido</p>
              <p className="num mt-0.5 font-semibold">
                <Sensitive>{money(totals.invested)}</Sensitive>
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground">Saldo em corretoras</p>
              <p className="num mt-0.5 font-semibold">
                <Sensitive>{money(totals.cash)}</Sensitive>
              </p>
            </div>
          </div>
        </Card>
      </div>
    </PrivacyScope>
  );
}
