import type { TxGroup } from "@/lib/constants";

/** Paginação do extrato de operações (compartilhado entre servidor e cliente). */

export const PER_PAGE_OPTIONS = [10, 25, 50, 100] as const;
export const DEFAULT_PER_PAGE = 25;
export const PER_PAGE_COOKIE = "mw_ops_per_page";

const GROUP_KEYS: TxGroup[] = ["trade", "income", "cash", "corporate"];

export function parsePerPage(raw: string | undefined | null): number {
  const n = Number(raw);
  return (PER_PAGE_OPTIONS as readonly number[]).includes(n) ? n : DEFAULT_PER_PAGE;
}

export function parsePage(raw: string | undefined | null): number {
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

/** "trade,income" → ["trade","income"]; vazio, inválido ou todos = [] (Todas). */
export function parseGroups(raw: string | undefined | null): TxGroup[] {
  if (!raw) return [];
  const set = new Set(raw.split(",").filter((g): g is TxGroup => (GROUP_KEYS as string[]).includes(g)));
  return set.size === GROUP_KEYS.length ? [] : GROUP_KEYS.filter((g) => set.has(g));
}

/** Páginas a exibir na navegação; `null` = reticências. */
export function pageWindow(page: number, totalPages: number, radius = 1): (number | null)[] {
  if (totalPages <= 1) return [1];
  const pages = new Set([1, totalPages]);
  for (let p = page - radius; p <= page + radius; p++) if (p >= 1 && p <= totalPages) pages.add(p);
  const sorted = [...pages].sort((a, b) => a - b);
  const out: (number | null)[] = [];
  sorted.forEach((p, i) => {
    if (i > 0) {
      const gap = p - sorted[i - 1];
      if (gap === 2) out.push(p - 1);
      else if (gap > 2) out.push(null);
    }
    out.push(p);
  });
  return out;
}
