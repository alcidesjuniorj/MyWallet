"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Landmark, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { AssetClass, QuoteSource, RateIndex } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FormError, Input, Select, SubmitButton } from "@/components/ui/form";
import { formatCnpj } from "@/lib/cnpj";
import { ASSET_CLASS_LABEL, ASSET_CLASSES, DEFAULT_CURRENCY, RATE_INDEX_LABEL } from "@/lib/constants";
import { CNPJ_CLASSES, INDICATOR_LABEL, INDICATORS_BY_CLASS, type Indicator } from "@/lib/fundamentals";
import { deleteAssetAction, saveAssetAction } from "@/server/actions/assets";

export interface AssetEditable {
  id: string;
  ticker: string;
  name: string;
  assetClass: AssetClass;
  currency: "BRL" | "USD";
  quoteSource: QuoteSource;
  externalId: string | null;
  issuer: string | null;
  rateIndex: RateIndex | null;
  rate: number | null;
  maturity: string | null;
  manualPrice: number | null;
  cnpj?: string | null;
  indicators?: Record<Indicator, { auto: number | null; manual: number | null }>;
}

const fmtInd = (v: number | null | undefined) =>
  v === null || v === undefined ? "" : v.toLocaleString("pt-BR", { maximumFractionDigits: 4 });

/** CNPJ (classes brasileiras) e correção manual dos indicadores aplicáveis. */
function AssetExtraFields({ asset, cls, errors }: { asset?: AssetEditable; cls: AssetClass; errors: Record<string, string> }) {
  const [cleared, setCleared] = useState(0);
  const list = INDICATORS_BY_CLASS[cls];
  return (
    <>
      {CNPJ_CLASSES.includes(cls) && (
        <Field label="CNPJ (opcional)" htmlFor="as-cnpj" error={errors.cnpj}>
          <Input
            id="as-cnpj"
            name="cnpj"
            defaultValue={formatCnpj(asset?.cnpj)}
            inputMode="numeric"
            placeholder="00.000.000/0000-00"
            maxLength={18}
            onBlur={(e) => {
              const f = formatCnpj(e.currentTarget.value);
              if (f) e.currentTarget.value = f;
            }}
          />
        </Field>
      )}
      <input type="hidden" name="indicatorsForm" value="1" />
      {list.length > 0 && (
        <div className="space-y-2 rounded-xl border p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium">Indicadores</p>
            <button type="button" className="text-xs text-primary hover:underline" onClick={() => setCleared((n) => n + 1)}>
              Limpar valores manuais
            </button>
          </div>
          <p className="text-xs text-muted-foreground">Deixe em branco para usar o valor automático (atualizado uma vez por dia).</p>
          <div className="grid grid-cols-3 gap-3" key={cleared}>
            {list.map((k) => {
              const ind = asset?.indicators?.[k];
              return (
                <Field key={k} label={k === "dy" ? "DY (%)" : INDICATOR_LABEL[k]} htmlFor={`as-${k}`} error={errors[`${k}Manual`]}>
                  <Input
                    id={`as-${k}`}
                    name={`${k}Manual`}
                    inputMode="decimal"
                    defaultValue={cleared ? "" : fmtInd(ind?.manual)}
                    placeholder={ind?.auto !== null && ind?.auto !== undefined ? `auto: ${fmtInd(Number(ind.auto.toFixed(2)))}` : "auto: —"}
                  />
                </Field>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}

const SOURCE_LABEL: Record<QuoteSource, string> = {
  YAHOO: "Yahoo Finance",
  BRAPI: "brapi.dev",
  COINGECKO: "CoinGecko",
  FIXED_INCOME: "Marcação na curva",
  MANUAL: "Manual",
};

function useSaved(state: { ok?: boolean; message?: string } | null, onDone: () => void) {
  const router = useRouter();
  useEffect(() => {
    if (state?.ok) {
      toast.success(state.message ?? "Salvo");
      onDone();
      router.refresh();
    }
  }, [state, onDone, router]);
}

export function NewFixedIncomeButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Landmark className="h-4 w-4" /> Renda fixa
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Novo título de renda fixa" description="CDB, LCI, LCA, Tesouro, debêntures… marcados na curva.">
        <FixedIncomeForm onDone={() => setOpen(false)} />
      </Dialog>
    </>
  );
}

function FixedIncomeForm({ asset, onDone }: { asset?: AssetEditable; onDone: () => void }) {
  const [state, action] = useActionState(saveAssetAction, null);
  const [index, setIndex] = useState<RateIndex>(asset?.rateIndex ?? "CDI");
  useSaved(state, onDone);
  const fe = state?.fieldErrors ?? {};
  return (
    <form action={action} className="space-y-4">
      {asset && <input type="hidden" name="id" value={asset.id} />}
      <input type="hidden" name="assetClass" value="FIXED_INCOME" />
      <input type="hidden" name="currency" value="BRL" />
      <FormError message={state?.error} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Código" htmlFor="fi-ticker" error={fe.ticker} hint="Identificador curto, ex.: CDB-INTER-2028">
          <Input id="fi-ticker" name="ticker" defaultValue={asset?.ticker} placeholder="CDB-BANCO-2028" />
        </Field>
        <Field label="Emissor" htmlFor="fi-issuer">
          <Input id="fi-issuer" name="issuer" defaultValue={asset?.issuer ?? ""} placeholder="Banco X" />
        </Field>
      </div>
      <Field label="Nome" htmlFor="fi-name" error={fe.name}>
        <Input id="fi-name" name="name" defaultValue={asset?.name} placeholder="CDB Banco X 110% CDI" />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Indexador" htmlFor="fi-index">
          <Select id="fi-index" name="rateIndex" value={index} onChange={(e) => setIndex(e.target.value as RateIndex)}>
            {(Object.keys(RATE_INDEX_LABEL) as RateIndex[]).map((k) => (
              <option key={k} value={k}>
                {RATE_INDEX_LABEL[k]}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label={index === "PRE" ? "Taxa (% a.a.)" : index === "IPCA" ? "Spread (% a.a.)" : `% do ${index}`}
          htmlFor="fi-rate"
          error={fe.rate}
        >
          <Input id="fi-rate" name="rate" inputMode="decimal" defaultValue={asset?.rate ? String(asset.rate).replace(".", ",") : ""} placeholder={index === "PRE" ? "12,5" : index === "IPCA" ? "6,2" : "110"} />
        </Field>
      </div>
      <Field label="Vencimento" htmlFor="fi-mat">
        <Input id="fi-mat" name="maturity" type="date" defaultValue={asset?.maturity?.slice(0, 10) ?? ""} />
      </Field>
      <p className="text-xs text-muted-foreground">
        A aplicação é lançada como <strong>Compra</strong> (quantidade 1 × valor aplicado). O valor atual é calculado com as taxas diárias do CDI/SELIC e o IPCA mensal do Banco Central.
      </p>
      <div className="flex justify-end">
        <SubmitButton>{asset ? "Salvar" : "Cadastrar título"}</SubmitButton>
      </div>
    </form>
  );
}

export function NewManualAssetButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Plus className="h-4 w-4" /> Ativo manual
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Novo ativo" description="Para ativos sem cotação automática, informe o preço manualmente.">
        <AssetForm onDone={() => setOpen(false)} />
      </Dialog>
    </>
  );
}

function AssetForm({ asset, onDone }: { asset?: AssetEditable; onDone: () => void }) {
  const [state, action] = useActionState(saveAssetAction, null);
  const [cls, setCls] = useState<AssetClass>(asset?.assetClass ?? "STOCK_BR");
  const [source, setSource] = useState<QuoteSource>(asset?.quoteSource ?? "MANUAL");
  useSaved(state, onDone);
  const fe = state?.fieldErrors ?? {};
  return (
    <form action={action} className="space-y-4">
      {asset && <input type="hidden" name="id" value={asset.id} />}
      <FormError message={state?.error} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Código" htmlFor="as-ticker" error={fe.ticker}>
          <Input id="as-ticker" name="ticker" defaultValue={asset?.ticker} />
        </Field>
        <Field label="Classe" htmlFor="as-class">
          <Select id="as-class" name="assetClass" value={cls} onChange={(e) => setCls(e.target.value as AssetClass)}>
            {ASSET_CLASSES.filter((c) => c !== "FIXED_INCOME").map((c) => (
              <option key={c} value={c}>
                {ASSET_CLASS_LABEL[c]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Nome" htmlFor="as-name" error={fe.name}>
        <Input id="as-name" name="name" defaultValue={asset?.name} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Moeda" htmlFor="as-cur">
          <Select id="as-cur" name="currency" defaultValue={asset?.currency ?? DEFAULT_CURRENCY[cls]} key={cls}>
            <option value="BRL">Real (R$)</option>
            <option value="USD">Dólar (US$)</option>
          </Select>
        </Field>
        <Field label="Fonte de cotação" htmlFor="as-src">
          <Select id="as-src" name="quoteSource" value={source} onChange={(e) => setSource(e.target.value as QuoteSource)}>
            {(["YAHOO", "BRAPI", "COINGECKO", "MANUAL"] as QuoteSource[]).map((s) => (
              <option key={s} value={s}>
                {SOURCE_LABEL[s]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {source === "COINGECKO" && (
        <Field label="ID na CoinGecko" htmlFor="as-ext" hint="Ex.: bitcoin, ethereum, solana">
          <Input id="as-ext" name="externalId" defaultValue={asset?.externalId ?? ""} />
        </Field>
      )}
      {source === "MANUAL" && (
        <Field label="Preço atual" htmlFor="as-price">
          <Input id="as-price" name="manualPrice" inputMode="decimal" defaultValue={asset?.manualPrice ? String(asset.manualPrice).replace(".", ",") : ""} />
        </Field>
      )}
      <AssetExtraFields asset={asset} cls={cls} errors={fe} />
      <div className="flex justify-end">
        <SubmitButton>Salvar</SubmitButton>
      </div>
    </form>
  );
}

export function AssetRowActions({ asset, canDelete }: { asset: AssetEditable; canDelete: boolean }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  const remove = () => {
    if (!confirm(`Excluir o ativo ${asset.ticker}?`)) return;
    start(async () => {
      const r = await deleteAssetAction(asset.id);
      if (r?.error) toast.error(r.error);
      else toast.success("Ativo excluído");
      router.refresh();
    });
  };
  return (
    <div className="flex gap-0.5">
      <button onClick={() => setOpen(true)} className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={`Editar ${asset.ticker}`}>
        <Pencil className="h-4 w-4" />
      </button>
      {canDelete && (
        <button disabled={pending} onClick={remove} className="rounded-lg p-2 text-muted-foreground hover:bg-negative-soft hover:text-negative" aria-label={`Excluir ${asset.ticker}`}>
          <Trash2 className="h-4 w-4" />
        </button>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} title={`Editar ${asset.ticker}`}>
        {asset.assetClass === "FIXED_INCOME" ? <FixedIncomeForm asset={asset} onDone={() => setOpen(false)} /> : <AssetForm asset={asset} onDone={() => setOpen(false)} />}
      </Dialog>
    </div>
  );
}
