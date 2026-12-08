import type { Metadata } from "next";
import { Building2 } from "lucide-react";
import { BrokerAccountActions, LinkBrokerButton } from "@/components/brokers/broker-dialogs";
import { Card } from "@/components/ui/card";
import { Badge, EmptyState, PageHeader } from "@/components/ui/misc";
import { formatCnpj } from "@/lib/cnpj";
import { seriesColor } from "@/lib/constants";
import { prisma } from "@/lib/db";
import { money } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { cn } from "@/lib/utils";
import { getPortfolioView } from "@/server/queries/portfolio-view";

export const metadata: Metadata = { title: "Corretoras" };

const nameOf = (a: { nickname: string | null; broker: { name: string } }) => a.nickname || a.broker.name;

export default async function BrokersPage() {
  const user = await requireUser();
  const [accounts, brokers, view] = await Promise.all([
    prisma.brokerAccount.findMany({
      where: { userId: user.id },
      include: { broker: true, _count: { select: { transactions: true } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.broker.findMany({ where: { OR: [{ userId: null }, { userId: user.id }] }, orderBy: { name: "asc" } }),
    getPortfolioView(user.id),
  ]);

  return (
    <>
      <PageHeader
        title="Corretoras"
        description="Contas em que você opera. Compras e vendas podem ser feitas em corretoras distintas."
        actions={<LinkBrokerButton brokers={brokers.map((b) => ({ id: b.id, name: b.name, country: b.country, cnpj: b.cnpj }))} />}
      />
      {accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<Building2 className="h-6 w-6" />} title="Nenhuma corretora vinculada" description="Vincule as corretoras onde você tem conta para começar a lançar operações." />
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {accounts.map((a, i) => {
            const positions = view.byBroker.find((b) => b.key === a.id)?.value ?? 0;
            const cash = view.cash.filter((c) => c.brokerAccountId === a.id);
            return (
              <Card key={a.id} className={cn("p-5", !a.active && "opacity-60")}>
                <div className="flex items-start gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-sm font-bold text-white" style={{ background: seriesColor(i) }}>
                    {a.broker.name.slice(0, 2).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{a.nickname || a.broker.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {a.nickname ? a.broker.name : a.broker.country === "BR" ? "Brasil" : "Internacional"}
                      {a.accountNumber && ` · Conta ${a.accountNumber}`}
                    </p>
                    {a.cnpj && <p className="num truncate text-xs text-muted-foreground">CNPJ {formatCnpj(a.cnpj)}</p>}
                    {!a.active && <Badge className="mt-1">Inativa</Badge>}
                  </div>
                  <BrokerAccountActions
                    account={{
                      id: a.id,
                      name: nameOf(a),
                      nickname: a.nickname,
                      accountNumber: a.accountNumber,
                      cnpj: a.cnpj,
                      notes: a.notes,
                      active: a.active,
                      hasTx: a._count.transactions > 0,
                      brokerName: a.broker.name,
                    }}
                    others={accounts.filter((o) => o.id !== a.id).map((o) => ({ id: o.id, name: nameOf(o) }))}
                  />
                </div>
                {a.notes && <p className="mt-3 line-clamp-2 text-xs whitespace-pre-line text-muted-foreground" title={a.notes}>{a.notes}</p>}
                <div className="mt-5 grid grid-cols-2 gap-3 border-t pt-4 text-sm">
                  <div>
                    <p className="text-xs text-muted-foreground">Em ativos</p>
                    <p className="num font-semibold">{money(positions)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Saldo disponível</p>
                    {cash.length ? (
                      cash.map((c) => (
                        <p key={c.currency} className={cn("num font-semibold", c.balance < 0 && "text-negative")}>
                          {money(c.balance, c.currency)}
                        </p>
                      ))
                    ) : (
                      <p className="num font-semibold">{money(0)}</p>
                    )}
                  </div>
                </div>
                <p className="mt-3 text-xs text-muted-foreground">{a._count.transactions} operação(ões)</p>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
