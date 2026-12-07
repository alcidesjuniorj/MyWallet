"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { LayoutGrid, List } from "lucide-react";
import { ASSETS_VIEW_COOKIE, type AssetsView } from "@/lib/privacy";
import { cn } from "@/lib/utils";

const OPTIONS: { value: AssetsView; label: string; icon: typeof List }[] = [
  { value: "list", label: "Lista", icon: List },
  { value: "cards", label: "Cards", icon: LayoutGrid },
];

/** Alterna a visualização dos ativos entre lista e cards (lembrada em cookie). */
export function AssetsViewToggle({ view }: { view: AssetsView }) {
  const router = useRouter();
  const [pending, start] = useTransition();

  const choose = (v: AssetsView) => {
    if (v === view) return;
    try {
      document.cookie = `${ASSETS_VIEW_COOKIE}=${v}; path=/; max-age=31536000; samesite=lax`;
    } catch {
      /* sem cookies: a escolha não fica lembrada */
    }
    start(() => router.refresh());
  };

  return (
    <div className={cn("inline-flex rounded-xl bg-muted p-1", pending && "opacity-60")} role="radiogroup" aria-label="Visualização">
      {OPTIONS.map(({ value, label, icon: Icon }) => {
        const active = view === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => choose(value)}
            className={cn(
              "flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors",
              active ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        );
      })}
    </div>
  );
}
