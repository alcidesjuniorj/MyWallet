"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { AssetClass } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FormError, Input, SubmitButton, Textarea } from "@/components/ui/form";
import { ASSET_CLASS_COLOR, ASSET_CLASS_LABEL, ASSET_CLASSES, PORTFOLIO_COLORS } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { deletePortfolioAction, savePortfolioAction } from "@/server/actions/portfolios";

export interface PortfolioFormValue {
  id: string;
  name: string;
  description: string | null;
  color: string;
  targetAllocation: Partial<Record<AssetClass, number>> | null;
}

export function PortfolioFormButton({ portfolio, autoOpen = false }: { portfolio?: PortfolioFormValue; autoOpen?: boolean }) {
  const params = useSearchParams();
  const [open, setOpen] = useState(autoOpen && params.get("nova") === "1");
  return (
    <>
      {portfolio ? (
        <Button variant="outline" onClick={() => setOpen(true)}>
          <Pencil className="h-4 w-4" /> <span className="hidden sm:inline">Editar</span>
        </Button>
      ) : (
        <Button onClick={() => setOpen(true)}>
          <Plus className="h-4 w-4" /> Nova carteira
        </Button>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} title={portfolio ? "Editar carteira" : "Nova carteira"} description="Personalize nome, cor e metas de alocação.">
        <PortfolioForm portfolio={portfolio} onDone={() => setOpen(false)} />
      </Dialog>
    </>
  );
}

function PortfolioForm({ portfolio, onDone }: { portfolio?: PortfolioFormValue; onDone: () => void }) {
  const [state, action] = useActionState(savePortfolioAction, null);
  const [color, setColor] = useState(portfolio?.color ?? PORTFOLIO_COLORS[0]);
  const [targets, setTargets] = useState<Partial<Record<AssetClass, string>>>(
    Object.fromEntries(Object.entries(portfolio?.targetAllocation ?? {}).map(([k, v]) => [k, String(v)])),
  );
  const [showTargets, setShowTargets] = useState(!!portfolio?.targetAllocation);
  const router = useRouter();
  const sum = Object.values(targets).reduce((s, v) => s + (Number(String(v).replace(",", ".")) || 0), 0);

  useEffect(() => {
    if (state?.ok) {
      toast.success(state.message ?? "Salvo");
      onDone();
      router.refresh();
    }
  }, [state, onDone, router]);

  const remove = async () => {
    if (!portfolio) return;
    if (!confirm(`Excluir a carteira "${portfolio.name}" e TODAS as suas operações? Esta ação não pode ser desfeita.`)) return;
    await deletePortfolioAction(portfolio.id);
  };

  return (
    <form action={action} className="space-y-4">
      {portfolio && <input type="hidden" name="id" value={portfolio.id} />}
      <input type="hidden" name="color" value={color} />
      <FormError message={state?.error} />
      <Field label="Nome" htmlFor="pf-name" error={state?.fieldErrors?.name}>
        <Input id="pf-name" name="name" defaultValue={portfolio?.name} placeholder="Ex.: Aposentadoria, Dividendos, Cripto" maxLength={60} />
      </Field>
      <Field label="Descrição (opcional)" htmlFor="pf-desc">
        <Textarea id="pf-desc" name="description" defaultValue={portfolio?.description ?? ""} maxLength={200} rows={2} />
      </Field>
      <Field label="Cor">
        <div className="flex flex-wrap gap-2">
          {PORTFOLIO_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setColor(c)}
              className={cn("h-8 w-8 rounded-full ring-offset-2 ring-offset-card transition", color === c && "ring-2 ring-foreground")}
              style={{ background: c }}
              aria-label={`Cor ${c}`}
              aria-pressed={color === c}
            />
          ))}
        </div>
      </Field>

      <div className="rounded-2xl border">
        <button type="button" onClick={() => setShowTargets((s) => !s)} className="flex w-full items-center justify-between px-4 py-3 text-sm font-medium">
          Metas de alocação <span className="text-xs font-normal text-muted-foreground">{showTargets ? "ocultar" : "opcional"}</span>
        </button>
        {showTargets && (
          <div className="space-y-2 border-t px-4 py-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {ASSET_CLASSES.map((c) => (
                <label key={c} className="flex items-center gap-2 rounded-xl bg-muted/50 px-2.5 py-1.5 text-xs">
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: ASSET_CLASS_COLOR[c] }} />
                  <span className="min-w-0 flex-1 truncate">{ASSET_CLASS_LABEL[c]}</span>
                  <input
                    name={`target_${c}`}
                    inputMode="decimal"
                    value={targets[c] ?? ""}
                    onChange={(e) => setTargets((t) => ({ ...t, [c]: e.target.value }))}
                    className="num w-10 bg-transparent text-right focus:outline-none"
                    placeholder="0"
                    aria-label={`Meta ${ASSET_CLASS_LABEL[c]} (%)`}
                  />
                  %
                </label>
              ))}
            </div>
            <p className={cn("text-right text-xs", sum && Math.abs(sum - 100) > 0.01 ? "text-negative" : "text-muted-foreground")}>Soma: {sum.toFixed(1)}%</p>
          </div>
        )}
      </div>

      <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-between">
        {portfolio ? (
          <Button variant="ghost" className="text-negative hover:bg-negative-soft" onClick={remove}>
            <Trash2 className="h-4 w-4" /> Excluir carteira
          </Button>
        ) : (
          <span />
        )}
        <SubmitButton>{portfolio ? "Salvar alterações" : "Criar carteira"}</SubmitButton>
      </div>
    </form>
  );
}
