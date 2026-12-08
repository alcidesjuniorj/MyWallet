"use server";

import type { AssetClass, Currency, QuoteSource, RateIndex } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { cnpjField } from "@/lib/cnpj";
import { ASSET_CLASSES, DEFAULT_CURRENCY, DEFAULT_SOURCE } from "@/lib/constants";
import { CNPJ_CLASSES, appliesTo, parseManualIndicator, type Indicator } from "@/lib/fundamentals";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { parseDecimalInput } from "@/lib/utils";
import { searchAssets } from "@/lib/quotes/search";
import { zodFieldErrors, type ActionState } from "./types";

const assetSchema = z.object({
  id: z.string().optional(),
  ticker: z
    .string()
    .trim()
    .min(1, "Informe o código")
    .max(40)
    .transform((s) => s.toUpperCase()),
  name: z.string().trim().min(1, "Informe o nome").max(120),
  assetClass: z.enum(ASSET_CLASSES as [AssetClass, ...AssetClass[]]),
  currency: z.enum(["BRL", "USD"]).optional(),
  quoteSource: z.enum(["BRAPI", "YAHOO", "COINGECKO", "FIXED_INCOME", "MANUAL"]).optional(),
  externalId: z.string().trim().optional(),
  issuer: z.string().trim().optional(),
  rateIndex: z.enum(["PRE", "CDI", "SELIC", "IPCA"]).optional(),
  rate: z.string().optional(),
  maturity: z.string().optional(),
  manualPrice: z.string().optional(),
  /** presente só quando vem do formulário do ativo (evita apagar dados ao criar ativo por uma operação) */
  cnpj: z.string().optional(),
  indicatorsForm: z.string().optional(),
  peManual: z.string().optional(),
  pbManual: z.string().optional(),
  dyManual: z.string().optional(),
});

export type AssetInput = z.input<typeof assetSchema>;

/** Cria (ou retorna, se já existir pelo código) um ativo do usuário. */
export async function upsertAssetForUser(userId: string, input: AssetInput) {
  const parsed = assetSchema.safeParse(input);
  if (!parsed.success) return { error: zodFieldErrors(parsed.error.issues) } as const;
  const d = parsed.data;
  const isFixed = d.assetClass === "FIXED_INCOME";
  if (isFixed && (!d.rateIndex || !d.rate)) return { error: { rate: "Informe indexador e taxa" } } as const;

  const data = {
    name: d.name,
    assetClass: d.assetClass,
    currency: (d.currency ?? DEFAULT_CURRENCY[d.assetClass]) as Currency,
    quoteSource: (isFixed ? "FIXED_INCOME" : (d.quoteSource ?? DEFAULT_SOURCE[d.assetClass])) as QuoteSource,
    externalId: d.externalId || null,
    issuer: isFixed ? d.issuer || null : null,
    rateIndex: isFixed ? (d.rateIndex as RateIndex) : null,
    rate: isFixed ? parseDecimalInput(d.rate) : null,
    maturity: isFixed && d.maturity ? new Date(d.maturity) : null,
    manualPrice: d.manualPrice && Number(parseDecimalInput(d.manualPrice)) > 0 ? parseDecimalInput(d.manualPrice) : null,
  };

  // CNPJ: só quando o campo veio no formulário; fora das classes brasileiras fica vazio
  let cnpj: string | null | undefined;
  if (d.cnpj !== undefined) {
    const c = cnpjField.safeParse(d.cnpj);
    if (!c.success) return { error: { cnpj: "CNPJ inválido" } } as const;
    cnpj = CNPJ_CLASSES.includes(d.assetClass) ? c.data : null;
  }

  // indicadores manuais: só quando vierem do formulário do ativo
  let manual: { peManual: number | null; pbManual: number | null; dyManual: number | null } | undefined;
  if (d.indicatorsForm) {
    const fields = { pe: d.peManual, pb: d.pbManual, dy: d.dyManual } as const;
    const out: Record<string, number | null> = {};
    for (const [k, raw] of Object.entries(fields) as [Indicator, string | undefined][]) {
      const v = appliesTo(d.assetClass, k) ? parseManualIndicator(raw) : null;
      if (v === "invalid") return { error: { [`${k}Manual`]: "Informe um número maior ou igual a zero" } } as const;
      out[`${k}Manual`] = v;
    }
    manual = out as typeof manual;
  }

  let asset;
  if (d.id) {
    const owned = await prisma.asset.findFirst({ where: { id: d.id, userId } });
    if (!owned) return { error: { _: "Ativo não encontrado" } } as const;
    asset = await prisma.asset.update({ where: { id: d.id }, data: { ...data, ticker: d.ticker, ...(cnpj !== undefined && { cnpj }) } });
  } else {
    // formulário de novo ativo: não sobrescreve um ativo que já existe com o mesmo código
    if (d.indicatorsForm && (await prisma.asset.findUnique({ where: { userId_ticker: { userId, ticker: d.ticker } }, select: { id: true } })))
      return { error: { ticker: "Já existe um ativo com este código" } } as const;
    asset = await prisma.asset.upsert({
      where: { userId_ticker: { userId, ticker: d.ticker } },
      create: { ...data, ticker: d.ticker, userId, cnpj: cnpj ?? null },
      update: {},
    });
  }

  if (manual) {
    const prev = await prisma.assetFundamentals.findUnique({ where: { assetId: asset.id } });
    const changed = (["peManual", "pbManual", "dyManual"] as const).some((k) => (prev?.[k] === null || prev?.[k] === undefined ? null : Number(prev[k])) !== manual[k]);
    if (changed || !prev) {
      const values = { ...manual, manualUpdatedAt: changed ? new Date() : (prev?.manualUpdatedAt ?? null) };
      await prisma.assetFundamentals.upsert({ where: { assetId: asset.id }, create: { assetId: asset.id, ...values }, update: values });
    }
  }
  return { asset } as const;
}

export async function saveAssetAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const res = await upsertAssetForUser(user.id, Object.fromEntries(formData) as AssetInput);
  if ("error" in res) return { fieldErrors: res.error };
  revalidatePath("/", "layout");
  return { ok: true, message: formData.get("id") ? "Ativo atualizado" : "Ativo cadastrado" };
}

export async function deleteAssetAction(id: string): Promise<ActionState> {
  const user = await requireUser();
  const asset = await prisma.asset.findFirst({ where: { id, userId: user.id }, include: { _count: { select: { transactions: true } } } });
  if (!asset) return { error: "Ativo não encontrado" };
  if (asset._count.transactions > 0) return { error: "Ativo possui operações e não pode ser excluído" };
  await prisma.asset.delete({ where: { id } });
  revalidatePath("/", "layout");
  return { ok: true, message: "Ativo excluído" };
}

export async function searchAssetsAction(q: string) {
  const user = await requireUser();
  const term = q.trim().toUpperCase();
  const [own, remote] = await Promise.all([
    prisma.asset.findMany({
      where: {
        userId: user.id,
        OR: [{ ticker: { contains: term, mode: "insensitive" } }, { name: { contains: q.trim(), mode: "insensitive" } }],
      },
      take: 8,
      orderBy: { ticker: "asc" },
    }),
    term.length >= 2 ? searchAssets(q) : Promise.resolve([]),
  ]);
  const ownTickers = new Set(own.map((a) => a.ticker));
  return {
    own: own.map((a) => ({ id: a.id, ticker: a.ticker, name: a.name, assetClass: a.assetClass, currency: a.currency })),
    remote: remote.filter((r) => !ownTickers.has(r.ticker)),
  };
}
