"use server";

import { revalidatePath } from "next/cache";
import type { ImportOverrides, ImportPreview, ImportResult } from "@/lib/import/types";
import { requireUser } from "@/lib/session";
import { analyzeImport, commitImport, ImportError, undoImportBatch, type ImportFile } from "@/server/import";

type Res<T> = { ok: true; data: T } | { ok: false; error: string };

const MAX_FILES = 20;
const MAX_BYTES = 5 * 1024 * 1024;

async function readInput(fd: FormData): Promise<{ files: ImportFile[]; portfolioId: string; overrides: ImportOverrides }> {
  const files = fd.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
  if (!files.length) throw new ImportError("Selecione o arquivo .xlsx exportado da B3.");
  if (files.length > MAX_FILES) throw new ImportError(`Envie no máximo ${MAX_FILES} arquivos por vez.`);
  if (files.reduce((s, f) => s + f.size, 0) > MAX_BYTES) throw new ImportError("Arquivos muito grandes (máximo 5 MB no total).");
  const bad = files.find((f) => !/\.xlsx$/i.test(f.name));
  if (bad) throw new ImportError(`"${bad.name}" não é .xlsx. Envie o arquivo exportado da B3.`);
  let overrides: ImportOverrides = {};
  try {
    overrides = JSON.parse(String(fd.get("overrides") ?? "{}")) as ImportOverrides;
  } catch {
    overrides = {};
  }
  return {
    files: await Promise.all(files.map(async (f) => ({ name: f.name, buffer: Buffer.from(await f.arrayBuffer()) }))),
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
    const { files, portfolioId, overrides } = await readInput(fd);
    return { ok: true, data: await analyzeImport(user.id, files, portfolioId, overrides) };
  } catch (e) {
    return fail(e);
  }
}

export async function commitImportAction(fd: FormData): Promise<Res<ImportResult>> {
  const user = await requireUser();
  try {
    const { files, portfolioId, overrides } = await readInput(fd);
    const result = await commitImport(user.id, files, portfolioId, overrides);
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
