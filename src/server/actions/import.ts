"use server";

import { revalidatePath } from "next/cache";
import type { ImportOverrides, ImportPreview, ImportResult } from "@/lib/import/types";
import { requireUser } from "@/lib/session";
import { analyzeB3File, commitB3Import, ImportError, undoImportBatch, type ImportFile } from "@/server/import/b3-import";

type Res<T> = { ok: true; data: T } | { ok: false; error: string };

const MAX_BYTES = 5 * 1024 * 1024;

async function readInput(fd: FormData): Promise<{ file: ImportFile; portfolioId: string; overrides: ImportOverrides }> {
  const f = fd.get("file");
  if (!(f instanceof File) || f.size === 0) throw new ImportError("Selecione o arquivo .xlsx exportado da B3.");
  if (f.size > MAX_BYTES) throw new ImportError("Arquivo muito grande (máximo 5 MB).");
  if (!/\.xlsx$/i.test(f.name)) throw new ImportError("Formato não suportado: envie o arquivo .xlsx exportado da B3.");
  let overrides: ImportOverrides = {};
  try {
    overrides = JSON.parse(String(fd.get("overrides") ?? "{}")) as ImportOverrides;
  } catch {
    overrides = {};
  }
  return {
    file: { name: f.name, buffer: Buffer.from(await f.arrayBuffer()) },
    portfolioId: String(fd.get("portfolioId") ?? ""),
    overrides,
  };
}

function fail(e: unknown): { ok: false; error: string } {
  if (e instanceof ImportError) return { ok: false, error: e.message };
  console.error("[import]", e);
  return { ok: false, error: "Não foi possível processar o arquivo. Tente novamente." };
}

export async function previewImportAction(fd: FormData): Promise<Res<ImportPreview>> {
  const user = await requireUser();
  try {
    const { file, portfolioId, overrides } = await readInput(fd);
    const { preview } = await analyzeB3File(user.id, file, portfolioId, overrides);
    return { ok: true, data: preview };
  } catch (e) {
    return fail(e);
  }
}

export async function commitImportAction(fd: FormData): Promise<Res<ImportResult>> {
  const user = await requireUser();
  try {
    const { file, portfolioId, overrides } = await readInput(fd);
    const result = await commitB3Import(user.id, file, portfolioId, overrides);
    revalidatePath("/", "layout");
    return { ok: true, data: result };
  } catch (e) {
    return fail(e);
  }
}

export async function undoImportAction(batchId: string): Promise<Res<{ removed: number; assetsRemoved: number }>> {
  const user = await requireUser();
  try {
    const data = await undoImportBatch(user.id, batchId);
    revalidatePath("/", "layout");
    return { ok: true, data };
  } catch (e) {
    return fail(e);
  }
}
