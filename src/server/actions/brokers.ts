"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { cnpjField } from "@/lib/cnpj";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { MergeError, mergeBrokerAccounts, previewMerge, type MergePreview } from "@/server/brokers/merge";
import { zodFieldErrors, type ActionState } from "./types";

const accountFields = {
  nickname: z.string().trim().max(60).optional(),
  accountNumber: z.string().trim().max(40).optional(),
  cnpj: cnpjField,
  notes: z.string().trim().max(2000, "Máximo de 2000 caracteres").optional(),
};

const schema = z.object({
  brokerId: z.string().optional(),
  newBrokerName: z.string().trim().optional(),
  ...accountFields,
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
      cnpj: d.cnpj,
      notes: d.notes || null,
    },
  });
  revalidatePath("/", "layout");
  return { ok: true, message: "Corretora vinculada" };
}

const updateSchema = z.object({ id: z.string().min(1), ...accountFields });

export async function updateBrokerAccountAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = updateSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: zodFieldErrors(parsed.error.issues) };
  const d = parsed.data;
  const acc = await prisma.brokerAccount.findFirst({ where: { id: d.id, userId: user.id } });
  if (!acc) return { error: "Conta não encontrada" };
  await prisma.brokerAccount.update({
    where: { id: d.id },
    data: {
      nickname: d.nickname || null,
      accountNumber: d.accountNumber || null,
      cnpj: d.cnpj,
      notes: d.notes || null,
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

/** Prévia da junção de contas: lançamentos a mover, aliases e possíveis duplicatas. */
export async function previewMergeAction(sourceId: string, targetId: string): Promise<{ error?: string } & Partial<MergePreview>> {
  const user = await requireUser();
  try {
    return await previewMerge(user.id, sourceId, targetId);
  } catch (e) {
    if (e instanceof MergeError) return { error: e.message };
    throw e;
  }
}

/** Junta `sourceId` em `targetId`, excluindo as duplicatas escolhidas. */
export async function mergeBrokerAccountsAction(sourceId: string, targetId: string, deleteIds: string[]): Promise<ActionState> {
  const user = await requireUser();
  try {
    const r = await mergeBrokerAccounts(user.id, sourceId, targetId, deleteIds);
    revalidatePath("/", "layout");
    return { ok: true, message: `Contas unidas${r.deleted ? ` · ${r.deleted} duplicata(s) excluída(s)` : ""}` };
  } catch (e) {
    if (e instanceof MergeError) return { error: e.message };
    throw e;
  }
}
