"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDownLeft, ArrowUpRight, Banknote, CalendarClock, Gift, HandCoins, Landmark, Scissors } from "lucide-react";
import { toast } from "sonner";
import type { TransactionType } from "@prisma/client";
import { Card } from "@/components/ui/card";
import { Field, FormError, Input, Select, SubmitButton, Textarea } from "@/components/ui/form";
import { TX_LABEL } from "@/lib/constants";
import { money } from "@/lib/format";
import { cn, toDateInput } from "@/lib/utils";
import { saveTransactionAction } from "@/server/actions/transactions";
import { EVENT_FORM_TYPES, INCOME_FORM_TYPES, subTypeForKind } from "@/lib/tx-kinds";
import { AssetPicker, type OwnAsset, type PickedAsset } from "./asset-picker";

type Kind = "BUY" | "SELL" | "INCOME" | "LEND_FEE" | "DEPOSIT" | "WITHDRAW" | "EVENT";

const KINDS: { key: Kind; label: string; icon: typeof ArrowDownLeft; hint: string }[] = [
  { key: "BUY", label: "Compra", icon: ArrowDownLeft, hint: "Aquisição de ativos" },
  { key: "SELL", label: "Venda", icon: ArrowUpRight, hint: "Alienação de ativos" },
  { key: "INCOME", label: "Provento", icon: Gift, hint: "Dividendos, JCP, rendimentos" },
  { key: "LEND_FEE", label: "Aluguel", icon: HandCoins, hint: "Taxa de empréstimo (BTC)" },
  { key: "DEPOSIT", label: "Depósito", icon: Banknote, hint: "Aporte na corretora" },
  { key: "WITHDRAW", label: "Saque", icon: Landmark, hint: "Retirada da corretora" },
  { key: "EVENT", label: "Evento", icon: Scissors, hint: "Desdobro, grupamento, bonificação, devolução de capital" },
];

const INCOME_TYPES = INCOME_FORM_TYPES;
const EVENT_TYPES = EVENT_FORM_TYPES;

function kindOf(t: TransactionType): Kind {
  if (INCOME_TYPES.includes(t)) return "INCOME";
  if (EVENT_TYPES.includes(t)) return "EVENT";
  return t as Kind;
}

export interface TxInitial {
  id: string;
  type: TransactionType;
  portfolioId: string;
  brokerAccountId: string;
  asset: OwnAsset | null;
  date: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  fees: number;
  taxes: number;
  ratio: number | null;
  currency: "BRL" | "USD";
  fxRate: number;
  notes: string | null;
}

export interface TxFormOptions {
  portfolios: { id: string; name: string; color: string }[];
  accounts: { id: string; name: string }[];
  assets: OwnAsset[];
  usdBrl: number | null;
}

/** Mesma regra do servidor: com vírgula → formato BR ("1.234,56"); sem vírgula → ponto decimal. */
const n = (s: string) => {
  let x = String(s).trim();
  if (x.includes(",")) x = x.replace(/\./g, "").replace(",", ".");
  return Number(x) || 0;
};
const show = (v: number | undefined | null) => (v ? String(v).replace(".", ",") : "");

export function TransactionForm({
  options,
  initial,
  defaults,
}: {
  options: TxFormOptions;
  initial?: TxInitial;
  defaults?: { portfolioId?: string; type?: TransactionType; assetId?: string };
}) {
  const [state, action] = useActionState(saveTransactionAction, null);
  const router = useRouter();
  const again = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);

  const initialType = initial?.type ?? defaults?.type ?? "BUY";
  const [kind, setKind] = useState<Kind>(kindOf(initialType));
  const [subType, setSubType] = useState<TransactionType>(
    INCOME_TYPES.includes(initialType) || EVENT_TYPES.includes(initialType) ? initialType : "DIVIDEND",
  );
  const type: TransactionType = kind === "INCOME" || kind === "EVENT" ? subType : (kind as TransactionType);

  const defaultAsset = initial?.asset ?? options.assets.find((a) => a.id === defaults?.assetId) ?? null;
  const [asset, setAsset] = useState<PickedAsset | null>(defaultAsset ? { kind: "own", asset: defaultAsset } : null);
  const [portfolioId, setPortfolioId] = useState(initial?.portfolioId ?? defaults?.portfolioId ?? options.portfolios[0]?.id ?? "");

  const [qty, setQty] = useState(show(initial?.quantity) || "");
  const [unit, setUnit] = useState(show(initial?.unitPrice) || "");
  const [amount, setAmount] = useState(show(initial?.amount) || "");
  const [fees, setFees] = useState(show(initial?.fees) || "");
  const [taxes, setTaxes] = useState(show(initial?.taxes) || "");
  const [cashCurrency, setCashCurrency] = useState<"BRL" | "USD">(initial?.currency ?? "BRL");

  const fe = state?.fieldErrors ?? {};
  const isCash = kind === "DEPOSIT" || kind === "WITHDRAW";
  const currency = isCash ? cashCurrency : (asset?.asset.currency ?? "BRL");
  const isFixedIncome = asset?.asset.assetClass === "FIXED_INCOME";

  useEffect(() => {
    if (!state?.ok) return;
    toast.success(state.message ?? "Operação salva");
    if (again.current && !initial) {
      setQty("");
      setUnit("");
      setAmount("");
      setFees("");
      setTaxes("");
      setAsset(null);
      router.refresh();
    } else {
      router.push(`/carteiras/${portfolioId}?tab=operacoes`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  // Sugestão de IR de 15% para JCP
  useEffect(() => {
    if (type === "JCP" && amount && !taxes) setTaxes(show(Math.round(n(amount) * 0.15 * 100) / 100));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, amount]);

  const total = useMemo(() => {
    const q = n(qty),
      p = n(unit),
      f = n(fees),
      t = n(taxes),
      a = n(amount);
    switch (type) {
      case "BUY":
        return q * p + f;
      case "SELL":
        return q * p - f - t;
      case "CAPITAL_RETURN":
        return a;
      case "BONUS":
        return q * p;
      case "SPLIT":
      case "GROUPING":
        return null;
      default:
        return isCash ? a : a - t;
    }
  }, [type, qty, unit, fees, taxes, amount, isCash]);

  if (options.accounts.length === 0 || options.portfolios.length === 0) {
    return (
      <Card className="p-6 text-sm">
        <p className="font-medium">Antes de lançar operações:</p>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-muted-foreground">
          {options.accounts.length === 0 && (
            <li>
              <Link href="/corretoras" className="text-primary hover:underline">
                vincule ao menos uma corretora
              </Link>
            </li>
          )}
          {options.portfolios.length === 0 && (
            <li>
              <Link href="/carteiras?nova=1" className="text-primary hover:underline">
                crie uma carteira
              </Link>
            </li>
          )}
        </ul>
      </Card>
    );
  }

  return (
    <form ref={formRef} action={action} className="grid gap-4 lg:grid-cols-[1fr_320px] lg:gap-6" noValidate>
      {initial && <input type="hidden" name="id" value={initial.id} />}
      <input type="hidden" name="type" value={type} />

      <div className="space-y-4">
        {/* 1. Tipo */}
        <Card className="p-4 sm:p-5">
          <p className="mb-3 text-xs font-medium text-muted-foreground">Tipo de operação</p>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 xl:grid-cols-7" role="radiogroup" aria-label="Tipo de operação">
            {KINDS.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={kind === key}
                onClick={() => {
                  setKind(key);
                  setSubType((cur) => subTypeForKind(key, cur));
                }}
                className={cn(
                  "flex flex-col items-center gap-1.5 rounded-xl border px-2 py-3 text-xs font-medium transition",
                  kind === key ? "border-primary bg-primary-soft text-primary shadow-sm" : "border-border hover:bg-muted",
                )}
              >
                <Icon className="h-5 w-5" />
                {label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">{KINDS.find((k) => k.key === kind)?.hint}</p>
          {(kind === "INCOME" || kind === "EVENT") && (
            <div className="mt-3 flex flex-wrap gap-2">
              {(kind === "INCOME" ? INCOME_TYPES : EVENT_TYPES).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setSubType(t)}
                  className={cn(
                    "h-8 rounded-lg px-3 text-xs font-medium transition",
                    subType === t ? "bg-foreground text-background" : "bg-muted hover:bg-accent",
                  )}
                >
                  {TX_LABEL[t]}
                </button>
              ))}
            </div>
          )}
        </Card>

        {/* 2. Onde */}
        <Card className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
          <Field label="Carteira" htmlFor="portfolioId" error={fe.portfolioId}>
            <Select id="portfolioId" name="portfolioId" value={portfolioId} onChange={(e) => setPortfolioId(e.target.value)}>
              {options.portfolios.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Corretora" htmlFor="brokerAccountId" error={fe.brokerAccountId}>
            <Select id="brokerAccountId" name="brokerAccountId" defaultValue={initial?.brokerAccountId ?? options.accounts[0]?.id}>
              {options.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          </Field>
        </Card>

        {/* 3. Ativo + valores */}
        <Card className="space-y-4 p-4 sm:p-5">
          {!isCash && (
            <Field label="Ativo" error={undefined}>
              <AssetPicker ownAssets={options.assets} value={asset} onChange={setAsset} error={fe.assetId} />
            </Field>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Data" htmlFor="date" error={fe.date}>
              <Input id="date" name="date" type="date" defaultValue={initial ? initial.date.slice(0, 10) : toDateInput()} max={toDateInput()} />
            </Field>

            {isCash && (
              <Field label="Moeda" htmlFor="currency">
                <Select id="currency" name="currency" value={cashCurrency} onChange={(e) => setCashCurrency(e.target.value as "BRL" | "USD")}>
                  <option value="BRL">Real (R$)</option>
                  <option value="USD">Dólar (US$)</option>
                </Select>
              </Field>
            )}

            {(type === "BUY" || type === "SELL" || type === "BONUS") && (
              <>
                <Field
                  label={type === "BONUS" ? "Quantidade recebida" : "Quantidade"}
                  htmlFor="quantity"
                  error={fe.quantity}
                  hint={isFixedIncome ? "Renda fixa: use 1 e informe o valor aplicado como preço" : undefined}
                >
                  <Input id="quantity" name="quantity" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="0" aria-invalid={!!fe.quantity} />
                </Field>
                <Field
                  label={type === "BONUS" ? "Custo unitário atribuído" : isFixedIncome ? "Valor aplicado (por unidade)" : "Preço unitário"}
                  htmlFor="unitPrice"
                  error={fe.unitPrice}
                >
                  <Input id="unitPrice" name="unitPrice" inputMode="decimal" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="0,00" aria-invalid={!!fe.unitPrice} />
                </Field>
              </>
            )}

            {(type === "BUY" || type === "SELL") && (
              <Field label="Corretagem e taxas" htmlFor="fees" error={fe.fees} hint="Compõem o preço médio na compra">
                <Input id="fees" name="fees" inputMode="decimal" value={fees} onChange={(e) => setFees(e.target.value)} placeholder="0,00" />
              </Field>
            )}

            {(kind === "INCOME" || kind === "LEND_FEE" || isCash || type === "CAPITAL_RETURN") && (
              <Field
                label={isCash ? "Valor" : type === "CAPITAL_RETURN" ? "Valor recebido" : "Valor bruto"}
                htmlFor="amount"
                error={fe.amount}
                hint={type === "CAPITAL_RETURN" ? "Reduz o custo da posição; não é provento" : undefined}
              >
                <Input id="amount" name="amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" aria-invalid={!!fe.amount} />
              </Field>
            )}

            {(kind === "INCOME" || kind === "LEND_FEE" || type === "SELL") && (
              <Field label="IR retido na fonte" htmlFor="taxes" error={fe.taxes} hint={type === "JCP" ? "JCP: 15% retido na fonte (sugerido)" : "Opcional"}>
                <Input id="taxes" name="taxes" inputMode="decimal" value={taxes} onChange={(e) => setTaxes(e.target.value)} placeholder="0,00" />
              </Field>
            )}

            {(type === "SPLIT" || type === "GROUPING") && (
              <Field
                label={type === "SPLIT" ? "Fator (1 ação vira N)" : "Fator (N ações viram 1)"}
                htmlFor="ratio"
                error={fe.ratio}
                hint="Quantidade é ajustada; o custo total é preservado"
              >
                <Input id="ratio" name="ratio" inputMode="decimal" defaultValue={show(initial?.ratio)} placeholder="Ex.: 2" />
              </Field>
            )}

            {currency === "USD" && (
              <Field label="Câmbio USD/BRL" htmlFor="fxRate" hint="Usado para o custo em reais">
                <Input id="fxRate" name="fxRate" inputMode="decimal" defaultValue={show(initial?.fxRate ?? options.usdBrl ?? undefined)} placeholder="5,00" />
              </Field>
            )}
          </div>

          <Field label="Observações (opcional)" htmlFor="notes">
            <Textarea id="notes" name="notes" rows={2} defaultValue={initial?.notes ?? ""} maxLength={300} />
          </Field>
        </Card>
      </div>

      {/* Resumo */}
      <div className="lg:sticky lg:top-8 lg:self-start">
        <Card className="space-y-4 p-4 sm:p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <CalendarClock className="h-4 w-4" /> Resumo
          </div>
          <div>
            <p className="text-sm text-muted-foreground">
              {TX_LABEL[type]}
              {asset && !isCash ? ` · ${asset.asset.ticker}` : ""}
            </p>
            <p className="num mt-1 text-3xl font-semibold tracking-tight">{total === null ? "—" : money(total, currency)}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {type === "BUY" && "Sai do saldo da corretora"}
              {type === "SELL" && "Entra no saldo (líquido de taxas e IR)"}
              {(kind === "INCOME" || kind === "LEND_FEE") && "Entra no saldo (líquido de IR)"}
              {type === "DEPOSIT" && "Aumenta o saldo disponível"}
              {type === "WITHDRAW" && "Reduz o saldo disponível"}
              {kind === "EVENT" && type !== "CAPITAL_RETURN" && "Não movimenta o saldo"}
              {type === "CAPITAL_RETURN" && "Entra no saldo e reduz o custo da posição"}
            </p>
          </div>
          <FormError message={state?.error} />
          {Object.keys(fe).length > 0 && !state?.error && <FormError message="Revise os campos destacados." />}
          <div className="flex flex-col gap-2">
            <SubmitButton size="lg" onClick={() => (again.current = false)}>
              {initial ? "Salvar alterações" : "Registrar operação"}
            </SubmitButton>
            {!initial && (
              <SubmitButton variant="outline" onClick={() => (again.current = true)}>
                Registrar e lançar outra
              </SubmitButton>
            )}
          </div>
        </Card>
      </div>
    </form>
  );
}
