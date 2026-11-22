"use client";

import { useActionState, useEffect, useRef } from "react";
import { toast } from "sonner";
import { Field, Input, SubmitButton } from "@/components/ui/form";
import { changePasswordAction, updateProfileAction } from "@/server/actions/settings";

export function ProfileForm({ name }: { name: string }) {
  const [state, action] = useActionState(updateProfileAction, null);
  useEffect(() => {
    if (state?.ok) toast.success(state.message);
  }, [state]);
  return (
    <form action={action} className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <Field label="Nome" htmlFor="name" error={state?.fieldErrors?.name} className="flex-1">
        <Input id="name" name="name" defaultValue={name} />
      </Field>
      <SubmitButton>Salvar</SubmitButton>
    </form>
  );
}

export function PasswordForm() {
  const [state, action] = useActionState(changePasswordAction, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) {
      toast.success(state.message);
      ref.current?.reset();
    }
  }, [state]);
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
      <Field label="Senha atual" htmlFor="current" error={state?.fieldErrors?.current}>
        <Input id="current" name="current" type="password" autoComplete="current-password" />
      </Field>
      <Field label="Nova senha" htmlFor="next" error={state?.fieldErrors?.next}>
        <Input id="next" name="next" type="password" autoComplete="new-password" />
      </Field>
      <SubmitButton>Alterar</SubmitButton>
    </form>
  );
}
