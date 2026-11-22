"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { zodFieldErrors, type ActionState } from "./types";

const schema = z.object({
  brokerId: z.string().optional(),
  newBrokerName: z.string().trim().optional(),
  nickname: z.string().trim().max(60).optional(),
  accountNumber: z.string().trim().max(40).optional(),
});

export async function linkBrokerAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: zodFieldErrors(parsed.error.issues) };
  const d = parsed.data;

  let brokerId = d.brokerId && d.brokerId !== "__new" ? d.brokerId : null;
  if (!brokerId) {
    if (!d.newBrokerName) return { fieldErrors: { newBrokerName: "Informe o nome da corretora" } };
    const broker = await prisma.broker.upsert({
      where: { name_userId: { name: d.newBrokerName, userId: user.id } },
      create: { name: d.newBrokerName, userId: user.id },
      update: {},
    });
    brokerId = broker.id;
  } else {
    const ok = await prisma.broker.findFirst({ where: { id: brokerId, OR: [{ userId: null }, { userId: user.id }] } });
    if (!ok) return { fieldErrors: { brokerId: "Corretora inválida" } };
  }

  await prisma.brokerAccount.create({
    data: {
      userId: user.id,
      brokerId,
      nickname: d.nickname || null,
      accountNumber: d.accountNumber || null,
    },
  });
  revalidatePath("/", "layout");
  return { ok: true, message: "Corretora vinculada" };
}

export async function updateBrokerAccountAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const id = String(formData.get("id"));
  const acc = await prisma.brokerAccount.findFirst({ where: { id, userId: user.id } });
  if (!acc) return { error: "Conta não encontrada" };
  await prisma.brokerAccount.update({
    where: { id },
    data: {
      nickname: String(formData.get("nickname") ?? "").trim() || null,
      accountNumber: String(formData.get("accountNumber") ?? "").trim() || null,
    },
  });
  revalidatePath("/", "layout");
  return { ok: true, message: "Conta atualizada" };
}

/** Remove o vínculo; se houver operações, apenas desativa (histórico preservado). */
export async function unlinkBrokerAction(id: string): Promise<ActionState> {
  const user = await requireUser();
  const acc = await prisma.brokerAccount.findFirst({ where: { id, userId: user.id }, include: { _count: { select: { transactions: true } } } });
  if (!acc) return { error: "Conta não encontrada" };
  if (acc._count.transactions > 0) {
    await prisma.brokerAccount.update({ where: { id }, data: { active: !acc.active } });
    revalidatePath("/", "layout");
    return { ok: true, message: acc.active ? "Conta desativada (possui operações)" : "Conta reativada" };
  }
  await prisma.brokerAccount.delete({ where: { id } });
  revalidatePath("/", "layout");
  return { ok: true, message: "Vínculo removido" };
}
