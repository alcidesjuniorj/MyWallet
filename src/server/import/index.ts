import "server-only";
import type { ImportOverrides, ImportPreview, ImportResult } from "@/lib/import/types";
import { analyzeNegociacao, commitNegociacao } from "./b3-import";
import { analyzeProventos, commitProventos } from "./b3-proventos-import";
import { detectKind, readSheets, type ImportFile } from "./shared";

export { ImportError, listImportBatches, undoImportBatch, type ImportFile } from "./shared";

/** Detecta o relatório da B3 (Negociação ou Proventos) e analisa sem gravar. */
export async function analyzeImport(
  userId: string,
  files: ImportFile[],
  portfolioId: string,
  overrides: ImportOverrides = {},
): Promise<ImportPreview> {
  const sheets = await readSheets(files);
  const kind = detectKind(sheets);
  const analysis =
    kind === "negociacao"
      ? await analyzeNegociacao(userId, sheets, portfolioId, overrides)
      : await analyzeProventos(userId, sheets, portfolioId, overrides);
  return analysis.preview;
}

export async function commitImport(
  userId: string,
  files: ImportFile[],
  portfolioId: string,
  overrides: ImportOverrides = {},
): Promise<ImportResult> {
  const sheets = await readSheets(files);
  return detectKind(sheets) === "negociacao"
    ? commitNegociacao(userId, sheets, portfolioId, overrides)
    : commitProventos(userId, sheets, portfolioId, overrides);
}
