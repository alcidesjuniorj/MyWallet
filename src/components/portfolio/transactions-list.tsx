"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDownLeft, ArrowUpRight, Banknote, Gift, Pencil, Scissors, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { TransactionType } from "@prisma/client";
import { Sensitive } from "@/components/privacy/privacy";
import { TX_GROUP, TX_LABEL, type TxGroup } from "@/lib/constants";
import { date, money, price, quantity } from "@/lib/format";
import { cn } from "@/lib/utils";
import { deleteTransactionAction } from "@/server/actions/transactions";

export interface TxItem {
  id: string;
  date: string;
  type: TransactionType;
  ticker: string | null;
  assetName: string | null;
  broker: string;
  portfolio: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  fees: number;
  taxes: number;
  ratio: number | null;
  currency: "BRL" | "USD";
  notes: string | null;
}

const GROUPS: { key: TxGroup | "ALL"; label: string }[] = [
  { key: "ALL", label: "Todas" },
  { key: "trade", label: "Compras e vendas" },
  { key: "income", label: "Proventos" },
  { key: "cash", label: "Saldo" },
  { key: "corporate", label: "Eventos" },
];

function total(t: TxItem) {
  switch (t.type) {
    case "BUY":
      return -(t.quantity * t.unitPrice + t.fees);
    case "SELL":
      return t.quantity * t.unitPrice - t.fees - t.taxes;
    case "WITHDRAW":
      return -t.amount;
    case "SPLIT":
    case "GROUPING":
    case "BONUS":
      return null;
    default:
      return t.amount - t.taxes;
  }
}

function TxIcon({ type }: { type: TransactionType }) {
  const g = TX_GROUP[type];
  const base = "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl";
  if (type === "BUY" || type === "DEPOSIT")
    return <span className={cn(base, "bg-primary-soft text-primary")}>{type === "BUY" ? <ArrowDownLeft className="h-4 w-4" /> : <Banknote className="h-4 w-4" />}</span>;
  if (type === "SELL" || type === "WITHDRAW") return <span className={cn(base, "bg-muted text-foreground")}><ArrowUpRight className="h-4 w-4" /></span>;
  if (g === "income") return <span className={cn(base, "bg-positive-soft text-positive")}><Gift className="h-4 w-4" /></span>;
  return <span className={cn(base, "bg-muted text-muted-foreground")}><Scissors className="h-4 w-4" /></span>;
}

function describe(t: TxItem) {
  if (t.type === "BUY" || t.type === "SELL" || t.type === "BONUS") return `${quantity(t.quantity)} × ${price(t.unitPrice, t.currency)}`;
  if (t.type === "SPLIT") return `1 → ${quantity(t.ratio)}`;
  if (t.type === "GROUPING") return `${quantity(t.ratio)} → 1`;
  if (t.taxes > 0) return `Bruto ${money(t.amount, t.currency)} · IR ${money(t.taxes, t.currency)}`;
  return null;
}

export function TransactionsList({ items, showPortfolio = false }: { items: TxItem[]; showPortfolio?: boolean }) {
  // conjunto vazio = "Todas"
  const [groups, setGroups] = useState<Set<TxGroup>>(() => new Set());
  const [q, setQ] = useState("");

  const toggleGroup = (key: TxGroup | "ALL") => {
    if (key === "ALL") return setGroups(new Set());
    setGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      // todas as categorias marcadas equivale a "Todas"
      return next.size === GROUPS.length - 1 ? new Set() : next;
    });
  };
  const [pending, start] = useTransition();
  const router = useRouter();

  const filtered = useMemo(() => {
    const term = q.trim().toUpperCase();
    return items.filter(
      (t) =>
        (groups.size === 0 || groups.has(TX_GROUP[t.type])) &&
        (!term || t.ticker?.includes(term) || t.broker.toUpperCase().includes(term) || t.assetName?.toUpperCase().includes(term)),
    );
  }, [items, groups, q]);

  const remove = (id: string) => {
    if (!confirm("Excluir esta operação? Posição, preço médio e saldo serão recalculados.")) return;
    start(async () => {
      const r = await deleteTransactionAction(id);
      if (r?.error) toast.error(r.error);
      else toast.success("Operação excluída");
      router.refresh();
    });
  };

  return (
    <div className={cn(pending && "opacity-60")}>
      <div className="flex flex-col gap-2 px-4 pb-3 sm:flex-row sm:items-center sm:px-5">
        <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
          {GROUPS.map((g) => {
            const active = g.key === "ALL" ? groups.size === 0 : groups.has(g.key);
            return (
              <button
                key={g.key}
                type="button"
                onClick={() => toggleGroup(g.key)}
                aria-pressed={active}
                className={cn(
                  "h-8 shrink-0 rounded-lg px-3 text-xs font-medium whitespace-nowrap transition-colors",
                  active ? "bg-primary-soft text-primary" : "bg-muted hover:bg-accent",
                )}
              >
                {g.label}
              </button>
            );
          })}
        </div>
        <label className="relative sm:ml-auto sm:w-56">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar ativo ou corretora"
            className="h-8 w-full rounded-lg border border-input bg-card pr-2 pl-8 text-xs focus:ring-2 focus:ring-ring/40 focus:outline-none"
          />
        </label>
      </div>

      {filtered.length === 0 ? (
        <p className="border-t px-5 py-10 text-center text-sm text-muted-foreground">Nenhuma operação encontrada.</p>
      ) : (
        <ul className="divide-y border-t">
          {filtered.map((t) => {
            const v = total(t);
            const detail = describe(t);
            return (
              <li key={t.id} className="group flex items-center gap-3 px-4 py-3 sm:px-5">
                <TxIcon type={t.type} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {TX_LABEL[t.type]}
                    {t.ticker && <span className="ml-1.5 font-semibold">{t.ticker}</span>}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {date(t.date)} · {t.broker}
                    {showPortfolio && ` · ${t.portfolio}`}
                    {detail && (
                      <span className="hidden sm:inline">
                        {" · "}
                        <Sensitive>{detail}</Sensitive>
                      </span>
                    )}
                  </p>
                </div>
                <div className="text-right">
                  {v !== null ? (
                    <p className={cn("num text-sm font-semibold", v > 0 ? "text-positive" : "text-foreground")}>
                      <Sensitive>
                        {v > 0 ? "+" : ""}
                        {money(v, t.currency)}
                      </Sensitive>
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">evento</p>
                  )}
                  {detail && (
                    <p className="num text-[11px] text-muted-foreground sm:hidden">
                      <Sensitive>{detail}</Sensitive>
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 gap-0.5 sm:opacity-0 sm:transition sm:group-hover:opacity-100 sm:focus-within:opacity-100">
                  <Link href={`/operacoes/${t.id}/editar`} className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Editar">
                    <Pencil className="h-4 w-4" />
                  </Link>
                  <button onClick={() => remove(t.id)} className="rounded-lg p-2 text-muted-foreground hover:bg-negative-soft hover:text-negative" aria-label="Excluir">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
