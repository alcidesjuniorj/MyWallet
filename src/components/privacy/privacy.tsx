"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { Eye, EyeOff } from "lucide-react";
import { cn } from "@/lib/utils";
import { PRIVACY_COOKIE, type PrivacyState } from "@/lib/privacy";

/**
 * Privacidade dos valores.
 * - Geral: oculta/exibe todos os valores (e limpa as escolhas por bloco).
 * - Por bloco: cada bloco pode ser ocultado/exibido individualmente, sobrepondo o geral.
 * O estado fica em cookie para a página já vir do servidor com os valores ocultos.
 */

interface PrivacyCtx {
  hideAll: boolean;
  isHidden: (block?: string) => boolean;
  toggleAll: () => void;
  toggleBlock: (block: string) => void;
}

const Ctx = createContext<PrivacyCtx>({
  hideAll: false,
  isHidden: () => false,
  toggleAll: () => {},
  toggleBlock: () => {},
});

const ScopeCtx = createContext<string | undefined>(undefined);

function save(state: PrivacyState) {
  try {
    document.cookie = `${PRIVACY_COOKIE}=${encodeURIComponent(JSON.stringify(state))}; path=/; max-age=31536000; samesite=lax`;
  } catch {
    /* sem cookies: vale só nesta sessão da página */
  }
}

export function PrivacyProvider({ initial, children }: { initial: PrivacyState; children: ReactNode }) {
  const [state, setState] = useState<PrivacyState>(initial);

  const update = useCallback((next: PrivacyState) => {
    setState(next);
    save(next);
  }, []);

  const value = useMemo<PrivacyCtx>(
    () => ({
      hideAll: state.hideAll,
      isHidden: (block) => (block && block in state.blocks ? state.blocks[block] : state.hideAll),
      toggleAll: () => update({ hideAll: !state.hideAll, blocks: {} }),
      toggleBlock: (block) => {
        const current = block in state.blocks ? state.blocks[block] : state.hideAll;
        const blocks = { ...state.blocks };
        // voltar ao mesmo estado do geral remove a exceção
        if (!current === state.hideAll) delete blocks[block];
        else blocks[block] = !current;
        update({ hideAll: state.hideAll, blocks });
      },
    }),
    [state, update],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const usePrivacy = () => useContext(Ctx);

/** Valores ocultos no bloco atual (ou no geral, fora de um bloco). */
export function useHidden(block?: string) {
  const scope = useContext(ScopeCtx);
  return useContext(Ctx).isHidden(block ?? scope);
}

/** Delimita um bloco de informação com controle próprio de privacidade. */
export function PrivacyScope({ id, children }: { id: string; children: ReactNode }) {
  return <ScopeCtx.Provider value={id}>{children}</ScopeCtx.Provider>;
}

export const MASK = "••••••";

/** Valor sensível: exibido normalmente ou mascarado conforme a privacidade do bloco. */
export function Sensitive({ children, className, mask = MASK }: { children: ReactNode; className?: string; mask?: string }) {
  const hidden = useHidden();
  if (!hidden) return <>{children}</>;
  return (
    <span className={cn("select-none tracking-wider", className)} aria-label="Valor oculto" title="Valor oculto">
      {mask}
    </span>
  );
}

/** Botão geral: oculta/exibe todos os valores. */
export function PrivacyToggleAll({ variant = "icon", className }: { variant?: "icon" | "row"; className?: string }) {
  const { hideAll, toggleAll } = usePrivacy();
  const Icon = hideAll ? EyeOff : Eye;
  const label = hideAll ? "Mostrar valores" : "Ocultar valores";
  if (variant === "row")
    return (
      <button
        type="button"
        onClick={toggleAll}
        aria-pressed={hideAll}
        className={cn(
          "flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
          className,
        )}
      >
        <Icon className="h-[18px] w-[18px]" />
        {label}
      </button>
    );
  return (
    <button
      type="button"
      onClick={toggleAll}
      aria-pressed={hideAll}
      aria-label={label}
      title={label}
      className={cn("rounded-xl p-2 text-muted-foreground hover:bg-muted hover:text-foreground", className)}
    >
      <Icon className="h-5 w-5" />
    </button>
  );
}

/** Botão do bloco: oculta/exibe só os valores deste bloco. */
export function BlockPrivacyToggle({ block, className }: { block?: string; className?: string }) {
  const scope = useContext(ScopeCtx);
  const id = block ?? scope;
  const { isHidden, toggleBlock } = usePrivacy();
  if (!id) return null;
  const hidden = isHidden(id);
  const Icon = hidden ? EyeOff : Eye;
  const label = hidden ? "Mostrar valores deste bloco" : "Ocultar valores deste bloco";
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleBlock(id);
      }}
      aria-pressed={hidden}
      aria-label={label}
      title={label}
      className={cn("-m-1 shrink-0 rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground", className)}
    >
      <Icon className="h-4 w-4" />
    </button>
  );
}
