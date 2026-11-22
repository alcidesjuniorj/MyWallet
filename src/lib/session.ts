import "server-only";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";

/** Retorna o usuário autenticado ou redireciona para o login. */
export async function requireUser() {
  const session = await auth();
  const id = session?.user?.id;
  if (!id) redirect("/login");
  const user = await prisma.user.findUnique({
    where: { id },
    select: { id: true, name: true, email: true, baseCurrency: true },
  });
  // token válido de um usuário que não existe mais: limpa a sessão (evita loop login ↔ dashboard)
  if (!user) redirect("/sair");
  return user;
}

export type SessionUser = Awaited<ReturnType<typeof requireUser>>;
