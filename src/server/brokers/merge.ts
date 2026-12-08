import "server-only";
import { prisma } from "@/lib/db";
import { findMergeDuplicates, type MergeDuplicate, type MergeTx } from "@/lib/broker-merge";

export class MergeError extends Error {}

export interface MergePreview {
  moved: number;
  aliases: string[];
  duplicates: MergeDuplicate[];
}

async function loadAccounts(userId: string, sourceId: string, targetId: string) {
  if (!sourceId || !targetId || sourceId === targetId) throw new MergeError("Escolha duas contas diferentes.");
  const [source, target] = await Promise.all([
    prisma.brokerAccount.findFirst({ where: { id: sourceId, userId }, include: { aliases: true } }),
    prisma.brokerAccount.findFirst({ where: { id: targetId, userId } }),
  ]);
  if (!source || !target) throw new MergeError("Conta não encontrada.");
  return { source, target };
}

async function mergeTxs(accountId: string): Promise<MergeTx[]> {
  const txs = await prisma.transaction.findMany({
    where: { brokerAccountId: accountId },
    select: { id: true, assetId: true, type: true, date: true, quantity: true, unitPrice: true, amount: true, importBatchId: true },
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
  });
  return txs.map((t) => ({
    id: t.id,
    assetId: t.assetId,
    type: t.type,
    date: t.date.toISOString().slice(0, 10),
    quantity: Number(t.quantity),
    unitPrice: Number(t.unitPrice),
    amount: Number(t.amount),
    imported: t.importBatchId !== null,
  }));
}

/** O que a junção da conta `sourceId` em `targetId` fará (nada é alterado). */
export async function previewMerge(userId: string, sourceId: string, targetId: string): Promise<MergePreview> {
  const { source } = await loadAccounts(userId, sourceId, targetId);
  const [src, dst] = await Promise.all([mergeTxs(sourceId), mergeTxs(targetId)]);
  return { moved: src.length, aliases: source.aliases.map((a) => a.alias), duplicates: findMergeDuplicates(src, dst) };
}

/**
 * Junta a conta `sourceId` em `targetId`: exclui as duplicatas escolhidas, move lançamentos e aliases,
 * mescla os dados da conta e exclui a origem. Tudo ou nada.
 */
export async function mergeBrokerAccounts(userId: string, sourceId: string, targetId: string, deleteIds: string[]) {
  const { source, target } = await loadAccounts(userId, sourceId, targetId);
  const preview = await previewMerge(userId, sourceId, targetId);
  const allowed = new Set(preview.duplicates.map((d) => d.deleteId));
  const toDelete = [...new Set(deleteIds)];
  if (toDelete.some((id) => !allowed.has(id))) throw new MergeError("Seleção de duplicatas inválida. Abra a junção novamente.");

  const notes = [target.notes, source.notes].filter((n) => n && n.trim()).join("\n\n") || null;

  await prisma.$transaction(async (tx) => {
    if (toDelete.length) await tx.transaction.deleteMany({ where: { id: { in: toDelete }, brokerAccountId: { in: [sourceId, targetId] } } });
    await tx.transaction.updateMany({ where: { brokerAccountId: sourceId }, data: { brokerAccountId: targetId } });
    await tx.brokerAlias.updateMany({ where: { brokerAccountId: sourceId, userId }, data: { brokerAccountId: targetId } });
    await tx.brokerAccount.update({
      where: { id: targetId },
      data: {
        notes,
        cnpj: target.cnpj ?? source.cnpj,
        accountNumber: target.accountNumber ?? source.accountNumber,
      },
    });
    await tx.brokerAccount.delete({ where: { id: sourceId } });
  });

  return { deleted: toDelete.length };
}
