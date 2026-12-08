"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { MergeDuplicate } from "@/lib/broker-merge";
import { TX_LABEL } from "@/lib/constants";
import { date, money, price, quantity } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FormError, Select } from "@/components/ui/form";
import { mergeBrokerAccountsAction, previewMergeAction } from "@/server/actions/brokers";

interface Preview {
  moved: number;
  aliases: string[];
  duplicates: MergeDuplicate[];
}

function describe(d: MergeDuplicate) {
  const t = d.source;
  const what = t.type === "BUY" || t.type === "SELL" ? `${quantity(t.quantity)} × ${price(t.unitPrice)}` : money(t.amount);
  return `${date(t.date)} · ${TX_LABEL[t.type]} · ${what}`;
}

/** Junta a conta `source` em outra conta do usuário. */
export function MergeAccountsDialog({
  open,
  onClose,
  source,
  others,
}: {
  open: boolean;
  onClose: () => void;
  source: { id: string; name: string };
  others: { id: string; name: string }[];
}) {
  const [targetId, setTargetId] = useState(others[0]?.id ?? "");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string>();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, startLoad] = useTransition();
  const [saving, startSave] = useTransition();
  const router = useRouter();
  const targetName = others.find((o) => o.id === targetId)?.name ?? "";

  useEffect(() => {
    if (!open || !targetId) return;
    let stale = false;
    setPreview(null);
    startLoad(async () => {
      const r = await previewMergeAction(source.id, targetId);
      if (stale) return; // o destino mudou enquanto esta prévia carregava
      if (r.error || !r.duplicates) {
        setError(r.error ?? "Não foi possível analisar as contas.");
        setPreview(null);
        return;
      }
      setError(undefined);
      setPreview({ moved: r.moved ?? 0, aliases: r.aliases ?? [], duplicates: r.duplicates });
      setSelected(new Set(r.duplicates.filter((d) => d.preselected).map((d) => d.deleteId)));
    });
    return () => {
      stale = true;
    };
  }, [open, targetId, source.id]);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const confirmMerge = () =>
    startSave(async () => {
      const r = await mergeBrokerAccountsAction(source.id, targetId, [...selected]);
      if (r?.error) {
        setError(r.error);
        return;
      }
      toast.success(r?.message ?? "Contas unidas");
      onClose();
      router.refresh();
    });

  return (
    <Dialog open={open} onClose={onClose} title="Juntar contas" description={`Os lançamentos de ${source.name} passam para a conta escolhida.`}>
      <div className="space-y-4">
        <FormError message={error} />
        {others.length === 0 ? (
          <p className="text-sm text-muted-foreground">Não há outra conta para juntar.</p>
        ) : (
          <>
            <Field label="Conta de destino" htmlFor="merge-target">
              <Select id="merge-target" value={targetId} onChange={(e) => setTargetId(e.target.value)}>
                {others.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </Select>
            </Field>

            {preview && (
              <div className="space-y-3 text-sm">
                <p>
                  <strong>{preview.moved}</strong> lançamento(s) passam para <strong>{targetName}</strong>
                  {preview.aliases.length > 0 && (
                    <>
                      {" "}
                      e as próximas importações com <strong>{preview.aliases.join(", ")}</strong> vão para ela
                    </>
                  )}
                  .
                </p>
                {preview.duplicates.length > 0 && (
                  <div className="rounded-xl border p-3">
                    <p className="mb-2 font-medium">Possíveis duplicatas ({preview.duplicates.length})</p>
                    <ul className="space-y-2">
                      {preview.duplicates.map((d) => {
                        const manual = d.preselected;
                        return (
                          <li key={d.deleteId}>
                            <label className="flex items-start gap-2">
                              <input type="checkbox" className="mt-1" checked={selected.has(d.deleteId)} onChange={() => toggle(d.deleteId)} />
                              <span>
                                {describe(d)}
                                <span className="block text-xs text-muted-foreground">
                                  {manual ? "Excluir cópia lançada à mão" : "Excluir cópia da origem"}
                                </span>
                              </span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
                <p className="rounded-xl bg-negative-soft p-3 text-xs text-negative">
                  Os lançamentos de {source.name} passam para {targetName} e {source.name} é excluída. Não é possível desfazer.
                </p>
              </div>
            )}

            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={onClose}>
                Cancelar
              </Button>
              <Button variant="danger" onClick={confirmMerge} disabled={!preview || loading || saving}>
                {saving ? "Juntando…" : "Juntar contas"}
              </Button>
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}
