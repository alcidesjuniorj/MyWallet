"use client";

import { useCallback, useEffect, useMemo, useOptimistic, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Gift,
  Pencil,
  Scissors,
  Search,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import type { TransactionType } from "@prisma/client";
import { Sensitive } from "@/components/privacy/privacy";
import { TX_GROUP, TX_LABEL, type TxGroup } from "@/lib/constants";
import { date, money, price, quantity } from "@/lib/format";
import { DEFAULT_PER_PAGE, PER_PAGE_COOKIE, PER_PAGE_OPTIONS, pageWindow } from "@/lib/pagination";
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

/** Paginação feita no servidor: filtros e página ficam na URL. */
export interface TxPaging {
  page: number;
  totalPages: number;
  total: number;
  perPage: number;
  groups: TxGroup[];
  q: string;
}

/** Próximo conjunto de grupos ao clicar em um botão (vazio = "Todas"). */
function nextGroups(current: TxGroup[], key: TxGroup | "ALL"): TxGroup[] {
  if (key === "ALL") return [];
  const next = current.includes(key) ? current.filter((g) => g !== key) : [...current, key];
  // todas as categorias marcadas equivale a "Todas"
  return next.length === GROUPS.length - 1 ? [] : next;
}

export function TransactionsList({ items, showPortfolio = false, paging }: { items: TxItem[]; showPortfolio?: boolean; paging?: TxPaging }) {
  const [localGroups, setLocalGroups] = useState<TxGroup[]>([]);
  const [optimisticGroups, setOptimisticGroups] = useOptimistic(paging?.groups ?? []);
  const groups = paging ? optimisticGroups : localGroups;
  const [q, setQ] = useState(paging?.q ?? "");
  const [pending, start] = useTransition();
  const router = useRouter();
  const pathname = usePathname();

  const navigate = useCallback(
    (changes: { groups?: TxGroup[]; q?: string; page?: number; perPage?: number }, scroll = false) => {
      if (!paging) return;
      const g = changes.groups ?? paging.groups;
      const term = (changes.q ?? paging.q).trim();
      const per = changes.perPage ?? paging.perPage;
      const page = changes.page ?? 1;
      const params = new URLSearchParams();
      if (g.length) params.set("tipo", g.join(","));
      if (term) params.set("q", term);
      if (per !== DEFAULT_PER_PAGE) params.set("por", String(per));
      if (page > 1) params.set("pagina", String(page));
      const qs = params.toString();
      start(() => {
        if (changes.groups) setOptimisticGroups(changes.groups);
        router.push(qs ? `${pathname}?${qs}` : pathname, { scroll });
      });
    },
    [paging, pathname, router, setOptimisticGroups],
  );

  const toggleGroup = (key: TxGroup | "ALL") => {
    const next = nextGroups(groups, key);
    if (paging) navigate({ groups: next });
    else setLocalGroups(next);
  };

  // busca no servidor com atraso, para não navegar a cada tecla
  const serverQ = paging?.q;
  useEffect(() => {
    if (serverQ === undefined || q.trim() === serverQ) return;
    const t = setTimeout(() => navigate({ q }), 350);
    return () => clearTimeout(t);
  }, [q, serverQ, navigate]);

  const setPerPage = (n: number) => {
    document.cookie = `${PER_PAGE_COOKIE}=${n}; path=/; max-age=31536000; samesite=lax`;
    navigate({ perPage: n });
  };

  const filtered = useMemo(() => {
    if (paging) return items; // já filtrado no servidor
    const term = q.trim().toUpperCase();
    return items.filter(
      (t) =>
        (groups.length === 0 || groups.includes(TX_GROUP[t.type])) &&
        (!term || t.ticker?.includes(term) || t.broker.toUpperCase().includes(term) || t.assetName?.toUpperCase().includes(term)),
    );
  }, [items, groups, q, paging]);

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
            const active = g.key === "ALL" ? groups.length === 0 : groups.includes(g.key);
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

      {paging && paging.total > 0 && (
        <Pagination paging={paging} onPage={(p) => navigate({ page: p }, true)} onPerPage={setPerPage} disabled={pending} />
      )}
    </div>
  );
}

function Pagination({
  paging,
  onPage,
  onPerPage,
  disabled,
}: {
  paging: TxPaging;
  onPage: (page: number) => void;
  onPerPage: (n: number) => void;
  disabled: boolean;
}) {
  const { page, totalPages, total, perPage } = paging;
  const from = (page - 1) * perPage + 1;
  const to = Math.min(page * perPage, total);
  const btn =
    "inline-flex h-8 min-w-8 items-center justify-center rounded-lg px-2 text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-40";

  return (
    <nav aria-label="Paginação" className="flex flex-col gap-3 border-t px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
      <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground sm:justify-start">
        <span className="num">
          {from}–{to} de {total}
        </span>
        <label className="flex items-center gap-1.5">
          Itens por página
          <select
            value={perPage}
            onChange={(e) => onPerPage(Number(e.target.value))}
            disabled={disabled}
            className="h-8 rounded-lg border border-input bg-card px-2 text-xs text-foreground focus:ring-2 focus:ring-ring/40 focus:outline-none"
          >
            {PER_PAGE_OPTIONS.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-1">
          <button type="button" className={cn(btn, "hover:bg-muted")} onClick={() => onPage(1)} disabled={disabled || page === 1} aria-label="Primeira página">
            <ChevronsLeft className="h-4 w-4" />
          </button>
          <button type="button" className={cn(btn, "hover:bg-muted")} onClick={() => onPage(page - 1)} disabled={disabled || page === 1} aria-label="Página anterior">
            <ChevronLeft className="h-4 w-4" />
          </button>
          {pageWindow(page, totalPages).map((p, i) =>
            p === null ? (
              <span key={`gap-${i}`} className="px-1 text-xs text-muted-foreground" aria-hidden>
                …
              </span>
            ) : (
              <button
                key={p}
                type="button"
                onClick={() => onPage(p)}
                disabled={disabled}
                aria-current={p === page ? "page" : undefined}
                aria-label={`Página ${p}`}
                className={cn(btn, "num", p === page ? "bg-primary-soft text-primary" : "hover:bg-muted")}
              >
                {p}
              </button>
            ),
          )}
          <button
            type="button"
            className={cn(btn, "hover:bg-muted")}
            onClick={() => onPage(page + 1)}
            disabled={disabled || page === totalPages}
            aria-label="Próxima página"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            className={cn(btn, "hover:bg-muted")}
            onClick={() => onPage(totalPages)}
            disabled={disabled || page === totalPages}
            aria-label="Última página"
          >
            <ChevronsRight className="h-4 w-4" />
          </button>
        </div>
      )}
    </nav>
  );
}
