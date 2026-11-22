"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Field, FormError, Input, SubmitButton } from "@/components/ui/form";
import { registerAction } from "@/server/actions/auth";

export default function RegisterPage() {
  const [state, action] = useActionState(registerAction, null);
  const fe = state?.fieldErrors ?? {};
  return (
    <>
      <h2 className="text-2xl font-semibold tracking-tight">Crie sua conta</h2>
      <p className="mt-1 text-sm text-muted-foreground">Leva menos de um minuto.</p>
      <form action={action} className="mt-8 space-y-4" noValidate>
        <FormError message={state?.error} />
        <Field label="Nome" htmlFor="name" error={fe.name}>
          <Input id="name" name="name" autoComplete="name" aria-invalid={!!fe.name} />
        </Field>
        <Field label="E-mail" htmlFor="email" error={fe.email}>
          <Input id="email" name="email" type="email" autoComplete="email" aria-invalid={!!fe.email} />
        </Field>
        <Field label="Senha" htmlFor="password" error={fe.password} hint="Mínimo de 8 caracteres">
          <Input id="password" name="password" type="password" autoComplete="new-password" aria-invalid={!!fe.password} />
        </Field>
        <Field label="Confirmar senha" htmlFor="confirm" error={fe.confirm}>
          <Input id="confirm" name="confirm" type="password" autoComplete="new-password" aria-invalid={!!fe.confirm} />
        </Field>
        <SubmitButton className="w-full" size="lg">
          Criar conta
        </SubmitButton>
      </form>
      <p className="mt-6 text-center text-sm text-muted-foreground">
        Já tem conta?{" "}
        <Link href="/login" className="font-medium text-primary hover:underline">
          Entrar
        </Link>
      </p>
    </>
  );
}
