"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Loader2, Search, X } from "lucide-react";
import type { AssetClass } from "@prisma/client";
import { AssetAvatar } from "@/components/ui/misc";
import { Select } from "@/components/ui/form";
import { ASSET_CLASS_LABEL, ASSET_CLASSES, DEFAULT_CURRENCY } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { searchAssetsAction } from "@/server/actions/assets";
import type { AssetSearchResult } from "@/lib/quotes/search";

export interface OwnAsset {
  id: string;
  ticker: string;
  name: string;
  assetClass: AssetClass;
  currency: "BRL" | "USD";
}

export type PickedAsset =
  | { kind: "own"; asset: OwnAsset }
  | { kind: "new"; asset: AssetSearchResult };

export function AssetPicker({
  ownAssets,
  value,
  onChange,
  error,
}: {
  ownAssets: OwnAsset[];
  value: PickedAsset | null;
  onChange: (v: PickedAsset | null) => void;
  error?: string;
}) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [remote, setRemote] = useState<AssetSearchResult[]>([]);
  const [searching, start] = useTransition();
  const [manual, setManual] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  const term = q.trim().toUpperCase();
  const own = ownAssets
    .filter((a) => !term || a.ticker.includes(term) || a.name.toUpperCase().includes(term))
    .slice(0, 8);

  useEffect(() => {
    if (term.length < 2) {
      setRemote([]);
      return;
    }
    const t = setTimeout(() => {
      start(async () => {
        const r = await searchAssetsAction(term);
        setRemote(r.remote);
      });
    }, 350);
    return () => clearTimeout(t);
  }, [term]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  // ----- Valor selecionado
  if (value) {
    const a = value.asset;
    return (
      <div className="space-y-2">
        <div className="flex items-center gap-3 rounded-xl border border-input bg-card px-3 py-2">
          <AssetAvatar ticker={a.ticker} assetClass={a.assetClass} size={34} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">{a.ticker}</p>
            <p className="truncate text-xs text-muted-foreground">{a.name}</p>
          </div>
          {value.kind === "new" && <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[10px] font-medium text-primary">novo</span>}
          <button type="button" onClick={() => onChange(null)} className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted" aria-label="Trocar ativo">
            <X className="h-4 w-4" />
          </button>
        </div>
        {value.kind === "own" ? (
          <input type="hidden" name="assetId" value={value.asset.id} />
        ) : (
          <>
            <input type="hidden" name="newTicker" value={a.ticker} />
            <input type="hidden" name="newName" value={a.name} />
            <input type="hidden" name="newCurrency" value={a.currency} />
            <input type="hidden" name="newSource" value={value.asset.quoteSource} />
            <input type="hidden" name="newExternalId" value={value.asset.externalId ?? ""} />
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">Classe:</span>
              <Select
                name="newClass"
                value={a.assetClass}
                onChange={(e) => {
                  const c = e.target.value as AssetClass;
                  onChange({ kind: "new", asset: { ...value.asset, assetClass: c, currency: DEFAULT_CURRENCY[c] } });
                }}
                className="h-8 w-auto text-xs"
              >
                {ASSET_CLASSES.filter((c) => c !== "FIXED_INCOME").map((c) => (
                  <option key={c} value={c}>
                    {ASSET_CLASS_LABEL[c]}
                  </option>
                ))}
              </Select>
            </div>
          </>
        )}
      </div>
    );
  }

  // ----- Cadastro manual
  if (manual) {
    return <ManualAsset onCancel={() => setManual(false)} onConfirm={(a) => onChange({ kind: "new", asset: a })} initialTicker={term} />;
  }

  // ----- Busca
  return (
    <div ref={boxRef} className="relative">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={(e) => {
            setOpen(true);
            // No celular, leva a busca ao topo para a lista de resultados não ficar sob o teclado/navegação
            if (window.matchMedia("(max-width: 1023px)").matches) {
              const el = e.currentTarget;
              setTimeout(() => el.scrollIntoView({ block: "start", behavior: "smooth" }), 50);
            }
          }}
          placeholder="Busque por código ou nome: PETR4, HGLG11, AAPL, BTC…"
          className={cn(
            "h-11 w-full scroll-mt-20 rounded-xl border border-input bg-card pr-9 pl-9 text-sm focus:border-ring focus:ring-2 focus:ring-ring/40 focus:outline-none",
            error && "border-negative",
          )}
          aria-invalid={!!error}
          autoComplete="off"
        />
        {searching && <Loader2 className="absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" />}
      </div>
      {open && (
        <div className="absolute z-30 mt-1 max-h-[min(20rem,50dvh)] w-full overflow-y-auto rounded-xl border bg-card p-1 shadow-xl">
          {own.length > 0 && (
            <>
              <p className="px-2 pt-1.5 pb-1 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">Meus ativos</p>
              {own.map((a) => (
                <Option key={a.id} ticker={a.ticker} name={a.name} cls={a.assetClass} onClick={() => onChange({ kind: "own", asset: a })} />
              ))}
            </>
          )}
          {remote.length > 0 && (
            <>
              <p className="px-2 pt-2 pb-1 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">Mercado</p>
              {remote.map((a) => (
                <Option key={`${a.quoteSource}-${a.assetClass}-${a.ticker}`} ticker={a.ticker} name={a.name} cls={a.assetClass} hint={a.exchange} onClick={() => onChange({ kind: "new", asset: a })} />
              ))}
            </>
          )}
          {term.length >= 2 && !searching && own.length === 0 && remote.length === 0 && (
            <p className="px-3 py-3 text-sm text-muted-foreground">Nenhum ativo encontrado.</p>
          )}
          <button type="button" onClick={() => setManual(true)} className="mt-1 w-full rounded-lg border-t px-3 py-2 text-left text-xs font-medium text-primary hover:bg-muted">
            + Cadastrar ativo manualmente
          </button>
        </div>
      )}
      {error && <p className="mt-1.5 text-xs font-medium text-negative">{error}</p>}
    </div>
  );
}

function Option({ ticker, name, cls, hint, onClick }: { ticker: string; name: string; cls: AssetClass; hint?: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-muted">
      <AssetAvatar ticker={ticker} assetClass={cls} size={30} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{ticker}</p>
        <p className="truncate text-xs text-muted-foreground">{name}</p>
      </div>
      <span className="shrink-0 text-[10px] text-muted-foreground">
        {ASSET_CLASS_LABEL[cls]}
        {hint ? ` · ${hint}` : ""}
      </span>
    </button>
  );
}

function ManualAsset({ onCancel, onConfirm, initialTicker }: { onCancel: () => void; onConfirm: (a: AssetSearchResult) => void; initialTicker: string }) {
  const [ticker, setTicker] = useState(initialTicker);
  const [name, setName] = useState("");
  const [cls, setCls] = useState<AssetClass>("STOCK_BR");
  return (
    <div className="space-y-2 rounded-xl border border-dashed p-3">
      <div className="grid grid-cols-2 gap-2">
        <input value={ticker} onChange={(e) => setTicker(e.target.value.toUpperCase())} placeholder="Código" className="h-9 rounded-lg border border-input bg-card px-2 text-sm" />
        <select value={cls} onChange={(e) => setCls(e.target.value as AssetClass)} className="h-9 rounded-lg border border-input bg-card px-2 text-sm">
          {ASSET_CLASSES.filter((c) => c !== "FIXED_INCOME").map((c) => (
            <option key={c} value={c}>
              {ASSET_CLASS_LABEL[c]}
            </option>
          ))}
        </select>
      </div>
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome do ativo" className="h-9 w-full rounded-lg border border-input bg-card px-2 text-sm" />
      <p className="text-[11px] text-muted-foreground">Renda fixa (CDB, LCI, Tesouro…) é cadastrada em Ativos, com indexador e taxa.</p>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="h-8 rounded-lg px-3 text-xs hover:bg-muted">
          Cancelar
        </button>
        <button
          type="button"
          disabled={!ticker}
          onClick={() =>
            onConfirm({ ticker, name: name || ticker, assetClass: cls, currency: DEFAULT_CURRENCY[cls], quoteSource: "YAHOO", externalId: null, exchange: "" })
          }
          className="h-8 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground disabled:opacity-50"
        >
          Usar ativo
        </button>
      </div>
    </div>
  );
}
