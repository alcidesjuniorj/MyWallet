"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Merge, Pencil, Plus, Power, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { MergeAccountsDialog } from "@/components/brokers/merge-dialog";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FormError, Input, Select, SubmitButton, Textarea } from "@/components/ui/form";
import { formatCnpj } from "@/lib/cnpj";
import { linkBrokerAction, unlinkBrokerAction, updateBrokerAccountAction } from "@/server/actions/brokers";

/** CNPJ e observação da conta (vincular e editar). */
function AccountExtraFields({
  idPrefix,
  cnpj,
  notes,
  errors,
}: {
  idPrefix: string;
  cnpj: string;
  notes: string;
  errors?: Record<string, string>;
}) {
  return (
    <>
      <Field label="CNPJ da corretora (opcional)" htmlFor={`${idPrefix}-cnpj`} error={errors?.cnpj}>
        <Input
          id={`${idPrefix}-cnpj`}
          name="cnpj"
          defaultValue={cnpj}
          inputMode="numeric"
          placeholder="00.000.000/0000-00"
          maxLength={18}
          onBlur={(e) => {
            const f = formatCnpj(e.currentTarget.value);
            if (f) e.currentTarget.value = f;
          }}
        />
      </Field>
      <Field label="Observação (opcional)" htmlFor={`${idPrefix}-notes`} error={errors?.notes}>
        <Textarea id={`${idPrefix}-notes`} name="notes" defaultValue={notes} maxLength={2000} rows={3} placeholder="Anotações gerais sobre esta conta" />
      </Field>
    </>
  );
}

export function LinkBrokerButton({
  brokers,
  autoOpen = false,
}: {
  brokers: { id: string; name: string; country: string; cnpj?: string | null }[];
  autoOpen?: boolean;
}) {
  const [open, setOpen] = useState(autoOpen);
  const [state, action] = useActionState(linkBrokerAction, null);
  const [brokerId, setBrokerId] = useState(brokers[0]?.id ?? "__new");
  const router = useRouter();

  useEffect(() => {
    if (state?.ok) {
      toast.success(state.message ?? "Corretora vinculada");
      setOpen(false);
      router.refresh();
    }
  }, [state, router]);

  const br = brokers.filter((b) => b.country === "BR");
  const intl = brokers.filter((b) => b.country !== "BR");

  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus className="h-4 w-4" /> Vincular corretora
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Vincular corretora" description="Informe uma corretora em que você possui conta.">
        <form action={action} className="space-y-4">
          <FormError message={state?.error} />
          <Field label="Corretora" htmlFor="brokerId" error={state?.fieldErrors?.brokerId}>
            <Select id="brokerId" name="brokerId" value={brokerId} onChange={(e) => setBrokerId(e.target.value)}>
              <optgroup label="Brasil">
                {br.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Internacional / Cripto">
                {intl.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </optgroup>
              <option value="__new">Outra corretora…</option>
            </Select>
          </Field>
          {brokerId === "__new" && (
            <Field label="Nome da corretora" htmlFor="newBrokerName" error={state?.fieldErrors?.newBrokerName}>
              <Input id="newBrokerName" name="newBrokerName" placeholder="Nome" />
            </Field>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Apelido (opcional)" htmlFor="nickname" hint="Ex.: XP - Conta PF">
              <Input id="nickname" name="nickname" maxLength={60} />
            </Field>
            <Field label="Nº da conta (opcional)" htmlFor="accountNumber">
              <Input id="accountNumber" name="accountNumber" maxLength={40} />
            </Field>
          </div>
          <AccountExtraFields
            key={brokerId}
            idPrefix="ln"
            cnpj={formatCnpj(brokers.find((b) => b.id === brokerId)?.cnpj)}
            notes=""
            errors={state?.fieldErrors}
          />
          <div className="flex justify-end">
            <SubmitButton>Vincular</SubmitButton>
          </div>
        </form>
      </Dialog>
    </>
  );
}

export function BrokerAccountActions({
  account,
  others,
}: {
  account: {
    id: string;
    name: string;
    nickname: string | null;
    accountNumber: string | null;
    cnpj: string | null;
    notes: string | null;
    active: boolean;
    hasTx: boolean;
    brokerName: string;
  };
  /** demais contas do usuário (destinos possíveis da junção) */
  others: { id: string; name: string }[];
}) {
  const [open, setOpen] = useState(false);
  const [merging, setMerging] = useState(false);
  const [state, action] = useActionState(updateBrokerAccountAction, null);
  const [pending, start] = useTransition();
  const router = useRouter();

  useEffect(() => {
    if (state?.ok) {
      toast.success(state.message ?? "Salvo");
      setOpen(false);
      router.refresh();
    }
  }, [state, router]);

  const toggle = () => {
    const msg = account.hasTx
      ? account.active
        ? "Desativar esta conta? O histórico de operações é mantido."
        : "Reativar esta conta?"
      : "Remover o vínculo com esta corretora?";
    if (!confirm(msg)) return;
    start(async () => {
      const r = await unlinkBrokerAction(account.id);
      if (r?.error) toast.error(r.error);
      else toast.success(r?.message ?? "Ok");
      router.refresh();
    });
  };

  return (
    <div className="flex gap-0.5">
      <button onClick={() => setOpen(true)} className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Editar">
        <Pencil className="h-4 w-4" />
      </button>
      {others.length > 0 && (
        <button
          onClick={() => setMerging(true)}
          className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground"
          aria-label="Juntar com outra conta…"
          title="Juntar com outra conta…"
        >
          <Merge className="h-4 w-4" />
        </button>
      )}
      <button
        disabled={pending}
        onClick={toggle}
        className="rounded-lg p-2 text-muted-foreground hover:bg-negative-soft hover:text-negative"
        aria-label={account.hasTx ? (account.active ? "Desativar" : "Reativar") : "Remover"}
        title={account.hasTx ? (account.active ? "Desativar" : "Reativar") : "Remover"}
      >
        {account.hasTx ? <Power className="h-4 w-4" /> : <Trash2 className="h-4 w-4" />}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={`Editar ${account.brokerName}`}>
        <form action={action} className="space-y-4">
          <input type="hidden" name="id" value={account.id} />
          <Field label="Apelido" htmlFor="ed-nick">
            <Input id="ed-nick" name="nickname" defaultValue={account.nickname ?? ""} />
          </Field>
          <Field label="Nº da conta" htmlFor="ed-num">
            <Input id="ed-num" name="accountNumber" defaultValue={account.accountNumber ?? ""} />
          </Field>
          <AccountExtraFields idPrefix="ed" cnpj={formatCnpj(account.cnpj)} notes={account.notes ?? ""} errors={state?.fieldErrors} />
          <FormError message={state?.error} />
          <div className="flex justify-end">
            <SubmitButton>Salvar</SubmitButton>
          </div>
        </form>
      </Dialog>
      {merging && <MergeAccountsDialog open={merging} onClose={() => setMerging(false)} source={{ id: account.id, name: account.name }} others={others} />}
    </div>
  );
}
