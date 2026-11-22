import { signOut } from "@/auth";

/** Encerra a sessão (usado quando o token aponta para um usuário inexistente). */
export async function GET() {
  await signOut({ redirectTo: "/login" });
}
