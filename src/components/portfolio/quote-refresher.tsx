"use client";

import { useEffect, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { refreshQuotesAction } from "@/server/actions/quotes";
import { dateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

const STALE_MS = 15 * 60 * 1000;

/** Botão "Atualizar cotações" + atualização automática quando as cotações estão velhas. */
export function QuoteRefresher({ lastQuoteAt, hasAssets }: { lastQuoteAt: string | null; hasAssets: boolean }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const auto = useRef(false);

  const run = (force: boolean, silent = false) =>
    start(async () => {
      const res = await refreshQuotesAction(force);
      router.refresh();
      if (silent) return;
      if (res.failed.length) toast.warning(`Sem cotação para: ${res.failed.join(", ")}. Usando o último preço conhecido.`);
      else toast.success(`Cotações atualizadas (${res.updated})`);
    });

  useEffect(() => {
    if (auto.current || !hasAssets) return;
    auto.current = true;
    const stale = !lastQuoteAt || Date.now() - new Date(lastQuoteAt).getTime() > STALE_MS;
    if (stale) run(false, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <button
      onClick={() => run(true)}
      disabled={pending}
      className="inline-flex h-10 items-center gap-2 rounded-xl border border-input bg-card px-3 text-xs font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-60"
      title="Atualizar cotações"
    >
      <RefreshCw className={cn("h-4 w-4", pending && "animate-spin")} />
      <span className="hidden sm:inline">{pending ? "Atualizando…" : lastQuoteAt ? `Cotações ${dateTime(lastQuoteAt)}` : "Atualizar cotações"}</span>
    </button>
  );
}
