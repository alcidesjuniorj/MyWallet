import Link from "next/link";
import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Entrar" };

export default function LoginPage() {
  return (
    <>
      <h2 className="text-2xl font-semibold tracking-tight">Bem-vindo de volta</h2>
      <p className="mt-1 text-sm text-muted-foreground">Entre para acompanhar suas carteiras.</p>
      <LoginForm />
      <p className="mt-6 text-center text-sm text-muted-foreground">
        Ainda não tem conta?{" "}
        <Link href="/cadastro" className="font-medium text-primary hover:underline">
          Criar conta
        </Link>
      </p>
    </>
  );
}
