"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { ASSET_CLASSES } from "@/lib/constants";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { parseDecimalInput } from "@/lib/utils";
import { zodFieldErrors, type ActionState } from "./types";

const schema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(2, "Informe um nome").max(60),
  description: z.string().trim().max(200).optional(),
  color: z.string().regex(/^#[0-9a-f]{6}$/i).default("#10b981"),
});

function readTargets(formData: FormData) {
  const targets: Record<string, number> = {};
  for (const c of ASSET_CLASSES) {
    const v = Number(parseDecimalInput(formData.get(`target_${c}`)));
    if (v > 0) targets[c] = v;
  }
  return Object.keys(targets).length ? targets : null;
}

export async function savePortfolioAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: zodFieldErrors(parsed.error.issues) };
  const { id, name, description, color } = parsed.data;
  const targetAllocation = readTargets(formData);
  if (targetAllocation) {
    const sum = Object.values(targetAllocation).reduce((a, b) => a + b, 0);
    if (Math.abs(sum - 100) > 0.01) return { error: `A soma das metas deve ser 100% (atual: ${sum.toFixed(2)}%)` };
  }

  if (id) {
    const p = await prisma.portfolio.findFirst({ where: { id, userId: user.id } });
    if (!p) return { error: "Carteira não encontrada" };
    await prisma.portfolio.update({
      where: { id },
      data: { name, description: description || null, color, targetAllocation: targetAllocation ?? undefined },
    });
    revalidatePath("/", "layout");
    return { ok: true, message: "Carteira atualizada" };
  }

  const p = await prisma.portfolio.create({
    data: { userId: user.id, name, description: description || null, color, targetAllocation: targetAllocation ?? undefined },
  });
  revalidatePath("/", "layout");
  redirect(`/carteiras/${p.id}`);
}

export async function deletePortfolioAction(id: string): Promise<ActionState> {
  const user = await requireUser();
  const p = await prisma.portfolio.findFirst({ where: { id, userId: user.id } });
  if (!p) return { error: "Carteira não encontrada" };
  await prisma.portfolio.delete({ where: { id } });
  revalidatePath("/", "layout");
  redirect("/carteiras");
}
