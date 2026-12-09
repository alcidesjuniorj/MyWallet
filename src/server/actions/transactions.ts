"use server";

import type { TransactionType } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { TX_GROUP, TX_TYPES } from "@/lib/constants";
import { prisma } from "@/lib/db";
import { computePosition } from "@/lib/finance/position";
import { quantity as fmtQty } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { parseDecimalInput } from "@/lib/utils";
import { refreshFx } from "@/lib/quotes/refresh";
import { toFin } from "@/server/queries/portfolio-view";
import { upsertAssetForUser, type AssetInput } from "./assets";
import type { ActionState } from "./types";

const num = (fd: FormData, k: string) => Number(parseDecimalInput(fd.get(k)));

export async function saveTransactionAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  const errors: Record<string, string> = {};

  const id = String(fd.get("id") ?? "") || null;
  const type = String(fd.get("type")) as TransactionType;
  if (!TX_TYPES.includes(type)) return { error: "Tipo de operação inválido" };
  const group = TX_GROUP[type];

  const portfolioId = String(fd.get("portfolioId") ?? "");
  const brokerAccountId = String(fd.get("brokerAccountId") ?? "");
  const dateStr = String(fd.get("date") ?? "");
  const date = new Date(`${dateStr}T00:00:00.000Z`);

  const [portfolio, account] = await Promise.all([
    prisma.portfolio.findFirst({ where: { id: portfolioId, userId: user.id } }),
    prisma.brokerAccount.findFirst({ where: { id: brokerAccountId, userId: user.id }, include: { broker: true } }),
  ]);
  if (!portfolio) errors.portfolioId = "Selecione a carteira";
  if (!account) errors.brokerAccountId = "Selecione a corretora";
  if (!dateStr || Number.isNaN(date.getTime())) errors.date = "Data inválida";
  else if (date.getTime() > Date.now() + 86_400_000) errors.date = "A data não pode estar no futuro";

  // ---- Ativo (existente ou novo vindo da busca)
  let assetId: string | null = null;
  let assetCurrency: "BRL" | "USD" = "BRL";
  if (group !== "cash") {
    const existing = String(fd.get("assetId") ?? "");
    if (existing) {
      const a = await prisma.asset.findFirst({ where: { id: existing, userId: user.id } });
      if (a) {
        assetId = a.id;
        assetCurrency = a.currency;
      }
    } else if (fd.get("newTicker")) {
      const res = await upsertAssetForUser(user.id, {
        ticker: String(fd.get("newTicker")),
        name: String(fd.get("newName") || fd.get("newTicker")),
        assetClass: String(fd.get("newClass")),
        currency: String(fd.get("newCurrency") || "") || undefined,
        quoteSource: String(fd.get("newSource") || "") || undefined,
        externalId: String(fd.get("newExternalId") || "") || undefined,
      } as AssetInput);
      if ("asset" in res && res.asset) {
        assetId = res.asset.id;
        assetCurrency = res.asset.currency;
      } else errors.assetId = "Não foi possível cadastrar o ativo";
    }
    if (!assetId && !errors.assetId) errors.assetId = "Selecione o ativo";
  }

  const currency = group === "cash" ? (String(fd.get("currency")) === "USD" ? "USD" : "BRL") : assetCurrency;

  // ---- Valores por tipo
  const quantity = num(fd, "quantity");
  const unitPrice = num(fd, "unitPrice");
  const amount = num(fd, "amount");
  const fees = num(fd, "fees");
  const taxes = num(fd, "taxes");
  const ratio = num(fd, "ratio");

  if (type === "BUY" || type === "SELL") {
    if (!(quantity > 0)) errors.quantity = "Quantidade deve ser maior que zero";
    if (!(unitPrice > 0)) errors.unitPrice = "Preço deve ser maior que zero";
  }
  if (type === "BONUS") {
    if (!(quantity > 0)) errors.quantity = "Quantidade deve ser maior que zero";
    if (unitPrice < 0) errors.unitPrice = "Custo inválido";
  }
  if (group === "income" || group === "cash" || type === "CAPITAL_RETURN") {
    if (!(amount > 0)) errors.amount = "Valor deve ser maior que zero";
  }
  if ((type === "SPLIT" || type === "GROUPING") && !(ratio > 0)) errors.ratio = "Informe o fator";
  if (fees < 0) errors.fees = "Valor inválido";
  if (taxes < 0) errors.taxes = "Valor inválido";

  if (Object.keys(errors).length) return { fieldErrors: errors };

  // ---- Venda: valida quantidade disponível na corretora (na data)
  if (type === "SELL" && assetId) {
    const prior = await prisma.transaction.findMany({
      where: { portfolioId, brokerAccountId, assetId, date: { lte: date }, ...(id ? { id: { not: id } } : {}) },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    });
    const available = computePosition(prior.map(toFin)).quantity.toNumber();
    if (quantity > available + 1e-9)
      return {
        fieldErrors: {
          quantity: `Disponível na ${account!.nickname || account!.broker.name} em ${dateStr.split("-").reverse().join("/")}: ${fmtQty(available)}`,
        },
      };
  }

  let fxRate = 1;
  if (currency === "USD") {
    const informed = num(fd, "fxRate");
    fxRate = informed > 0 ? informed : await refreshFx();
  }

  const data = {
    portfolioId,
    brokerAccountId,
    assetId,
    type,
    date,
    quantity: type === "BUY" || type === "SELL" || type === "BONUS" ? quantity : 0,
    unitPrice: type === "BUY" || type === "SELL" || type === "BONUS" ? unitPrice : 0,
    amount: group === "income" || group === "cash" || type === "CAPITAL_RETURN" ? amount : 0,
    fees: group === "trade" || group === "cash" ? fees : 0,
    taxes: type === "SELL" || group === "income" ? taxes : 0,
    ratio: type === "SPLIT" || type === "GROUPING" ? ratio : null,
    currency,
    fxRate,
    notes: String(fd.get("notes") ?? "").trim() || null,
  } as const;

  if (id) {
    const owned = await prisma.transaction.findFirst({ where: { id, portfolio: { userId: user.id } } });
    if (!owned) return { error: "Operação não encontrada" };
    await prisma.transaction.update({ where: { id }, data });
  } else {
    await prisma.transaction.create({ data });
  }

  revalidatePath("/", "layout");
  return { ok: true, message: id ? "Operação atualizada" : "Operação registrada" };
}

export async function deleteTransactionAction(id: string): Promise<ActionState> {
  const user = await requireUser();
  const tx = await prisma.transaction.findFirst({ where: { id, portfolio: { userId: user.id } } });
  if (!tx) return { error: "Operação não encontrada" };
  await prisma.transaction.delete({ where: { id } });
  revalidatePath("/", "layout");
  return { ok: true, message: "Operação excluída" };
}
