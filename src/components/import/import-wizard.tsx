"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Copy,
  FileSpreadsheet,
  History,
  Loader2,
  PlusCircle,
  RotateCcw,
  Undo2,
  Upload,
  XCircle,
} from "lucide-react";
import type { AssetClass } from "@prisma/client";
import { Button, buttonClasses } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, FormError, Input, Select } from "@/components/ui/form";
import { Badge, ClassBadge } from "@/components/ui/misc";
import { ASSET_CLASS_LABEL, TX_LABEL } from "@/lib/constants";
import { date as fmtDate, dateTime, money, price as fmtPrice, quantity as fmtQty } from "@/lib/format";
import type { ImportOverrides, ImportPreview, ImportPreviewRow, ImportResult, ImportRowStatus } from "@/lib/import/types";
import { cn } from "@/lib/utils";
import { commitImportAction, previewImportAction, undoImportAction } from "@/server/actions/import";

const B3_CLASSES: AssetClass[] = ["STOCK_BR", "FII", "ETF_BR", "BDR"];

const STATUS: Record<ImportRowStatus, { label: string; icon: typeof CheckCircle2; className: string }> = {
  new: { label: "Nova", icon: PlusCircle, className: "bg-positive-soft text-positive" },
  imported: { label: "Já importada", icon: CheckCircle2, className: "bg-muted text-muted-foreground" },
  duplicate: { label: "Possível duplicata", icon: Copy, className: "bg-warning/15 text-warning" },
  error: { label: "Com erro", icon: XCircle, className: "bg-negative-soft text-negative" },
  unsupported: { label: "Não suportado", icon: Ban, className: "bg-muted text-muted-foreground" },
};
const FILTERS: Array<ImportRowStatus | "all"> = ["all", "new", "imported", "duplicate", "error", "unsupported"];

const SOURCE_LABEL: Record<string, string> = { B3_NEGOCIACAO: "Negociação", B3_PROVENTOS: "Proventos" };

function StatusBadge({ status }: { status: ImportRowStatus }) {
  const s = STATUS[status];
  const Icon = s.icon;
  return (
    <Badge className={s.className}>
      <Icon className="h-3 w-3" aria-hidden />
      {s.label}
    </Badge>
  );
}

function Stat({ label, value, hint }: { label: string; value: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <div className="rounded-xl border bg-card px-3 py-2.5">
      <div className="text-[11px] font-medium text-muted-foreground">{label}</div>
      <div className="num mt-0.5 text-lg font-semibold">{value}</div>
      {hint && <div className="text-[11px] text-muted-foreground">{hint}</div>}
    </div>
  );
}

function RowNotes({ r }: { r: ImportPreviewRow }) {
  return (
    <>
      {r.message && r.status !== "imported" && <div className="mt-1 text-[11px] text-muted-foreground">{r.message}</div>}
      {r.warning && (
        <div className="mt-1 flex items-start justify-end gap-1 text-[11px] text-warning">
          <AlertTriangle className="mt-px h-3 w-3 shrink-0" aria-hidden />
          <span className="text-left">{r.warning}</span>
        </div>
      )}
    </>
  );
}

export function ImportWizard({
  portfolios,
  initialPortfolioId,
}: {
  portfolios: { id: string; name: string }[];
  initialPortfolioId: string;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [portfolioId, setPortfolioId] = useState(initialPortfolioId);
  const [files, setFiles] = useState<File[]>([]);
  const [overrides, setOverrides] = useState<ImportOverrides>({});
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string>();
  const [filter, setFilter] = useState<ImportRowStatus | "all">("all");
  const [showAll, setShowAll] = useState(false);
  const [analyzing, startAnalyze] = useTransition();
  const [committing, startCommit] = useTransition();
  const [dragging, setDragging] = useState(false);

  const isIncome = preview?.kind === "proventos";
  const noun = (n: number, kind = preview?.kind ?? result?.kind) =>
    kind === "proventos" ? (n === 1 ? "provento" : "proventos") : n === 1 ? "operação" : "operações";

  const formData = (ov: ImportOverrides) => {
    const fd = new FormData();
    files.forEach((f) => fd.append("file", f));
    fd.set("portfolioId", portfolioId);
    fd.set("overrides", JSON.stringify(ov));
    return fd;
  };

  const analyze = (ov: ImportOverrides = overrides) => {
    if (!files.length) return setError("Selecione o arquivo .xlsx exportado da B3.");
    setError(undefined);
    startAnalyze(async () => {
      const res = await previewImportAction(formData(ov));
      if (!res.ok) {
        setPreview(null);
        setError(res.error);
        return;
      }
      // guarda a classe/nome sugeridos dos ativos novos para a confirmação usar os mesmos
      const assets = { ...(ov.assets ?? {}) };
      for (const a of res.data.assets) if (!a.exists && !assets[a.ticker]) assets[a.ticker] = { assetClass: a.assetClass, name: a.name };
      setOverrides({ ...ov, assets });
      setPreview(res.data);
    });
  };

  const reset = (keepFiles = false) => {
    setPreview(null);
    setResult(null);
    setOverrides({});
    setError(undefined);
    setFilter("all");
    setShowAll(false);
    if (!keepFiles) {
      setFiles([]);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const pickFiles = (list: FileList | null | undefined) => {
    reset(true);
    setFiles(list ? Array.from(list) : []);
  };

  const commit = () => {
    startCommit(async () => {
      const res = await commitImportAction(formData(overrides));
      if (!res.ok) {
        setError(res.error);
        toast.error(res.error);
        return;
      }
      setResult(res.data);
      setPreview(null);
      toast.success(`${res.data.imported} ${noun(res.data.imported, res.data.kind)} importados`);
      router.refresh();
    });
  };

  const setAccount = (key: string, accountId: string) => {
    const next = { ...overrides, accounts: { ...(overrides.accounts ?? {}), [key]: accountId } };
    setOverrides(next);
    analyze(next);
  };

  const setAsset = (ticker: string, patch: Partial<{ assetClass: AssetClass; name: string }>, reanalyze = false) => {
    const cur = overrides.assets?.[ticker] ?? { assetClass: "STOCK_BR" as AssetClass, name: ticker };
    const next = { ...overrides, assets: { ...(overrides.assets ?? {}), [ticker]: { ...cur, ...patch } } };
    setOverrides(next);
    // em proventos, a classe define o tipo do "Rendimento" (FII ou dividendo)
    if (reanalyze) analyze(next);
  };

  const brokerName = useMemo(() => new Map(preview?.brokers.map((b) => [b.key, b.name]) ?? []), [preview]);
  const rows = useMemo(() => (preview?.rows ?? []).filter((r) => filter === "all" || r.status === filter), [preview, filter]);
  const visibleRows = showAll ? rows : rows.slice(0, 40);
  // valor que entra com as linhas novas (proventos e devoluções de capital)
  const incomeTotal = preview ? Object.values(preview.incomeByType).reduce((s, v) => s + v, 0) : 0;
  const eventLabel = (r: ImportPreviewRow) => (r.incomeType ? TX_LABEL[r.incomeType] : r.event ?? "");

  // ---------------------------------------------------------------- resultado
  if (result) {
    const income = result.kind === "proventos";
    return (
      <Card>
        <CardBody className="flex flex-col items-center gap-4 py-10 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-positive-soft text-positive">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-base font-semibold">Importação concluída</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {result.imported} {noun(result.imported, result.kind)} importados
              {result.skipped > 0 && ` · ${result.skipped} ignorados`}
              {result.assetsCreated > 0 && ` · ${result.assetsCreated} ativos cadastrados`}
              {result.accountsCreated > 0 && ` · ${result.accountsCreated} contas criadas`}
              {result.depositsCreated > 0 && ` · ${result.depositsCreated} aportes automáticos`}
            </p>
            <p className="mt-3 max-w-lg text-xs text-muted-foreground">
              {income
                ? "Os proventos entram pelo valor líquido (JCP já sem o IR retido) e aparecem na aba Proventos da carteira."
                : "O relatório de negociação não traz bonificações, desdobramentos nem proventos. Confira as quantidades com o relatório “Posição” da B3 e lance esses eventos, se houver."}
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <Link href={`/carteiras/${portfolioId}${income ? "?tab=proventos" : ""}`} className={buttonClasses("primary")}>
              Ver carteira
            </Link>
            <UndoButton batchId={result.batchId} onDone={() => reset()} variant="outline" label="Desfazer importação" />
            <Button variant="ghost" onClick={() => reset()}>
              <RotateCcw className="h-4 w-4" /> Importar outro arquivo
            </Button>
          </div>
        </CardBody>
      </Card>
    );
  }

  return (
    <>
      {/* ---------------------------------------------------------- passo 1 */}
      <Card>
        <CardHeader
          title="1. Arquivos"
          description="Na Área do Investidor B3: Extratos → Negociação ou Proventos Recebidos → filtre o período → Baixar (Excel). Pode enviar vários arquivos do mesmo tipo de uma vez."
        />
        <CardBody className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] md:items-end">
          <Field label="Carteira de destino" htmlFor="portfolioId">
            <Select
              id="portfolioId"
              value={portfolioId}
              onChange={(e) => {
                setPortfolioId(e.target.value);
                reset(true);
              }}
            >
              {portfolios.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Arquivos da B3 (.xlsx)" htmlFor="file">
            <label
              htmlFor="file"
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                pickFiles(e.dataTransfer.files);
              }}
              className={cn(
                "flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-dashed border-input bg-card px-3 text-sm transition-colors hover:bg-muted",
                dragging && "border-primary bg-primary-soft",
              )}
            >
              <FileSpreadsheet className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span className={cn("truncate", !files.length && "text-muted-foreground")}>
                {files.length === 0 ? "Escolha ou arraste os arquivos" : files.length === 1 ? files[0].name : `${files.length} arquivos selecionados`}
              </span>
            </label>
            <Input
              ref={fileRef}
              id="file"
              type="file"
              multiple
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="sr-only"
              onChange={(e) => pickFiles(e.target.files)}
            />
          </Field>

          <Button onClick={() => analyze()} disabled={!files.length || !portfolioId || analyzing}>
            {analyzing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            Analisar
          </Button>
        </CardBody>
        {files.length > 1 && (
          <div className="flex flex-wrap gap-1 px-4 pb-4 sm:px-5">
            {files.map((f) => (
              <Badge key={f.name}>{f.name}</Badge>
            ))}
          </div>
        )}
        {!portfolios.length && (
          <div className="px-4 pb-4 sm:px-5">
            <FormError message="Crie uma carteira antes de importar." />
          </div>
        )}
        {error && (
          <div className="px-4 pb-4 sm:px-5">
            <FormError message={error} />
          </div>
        )}
      </Card>

      {preview && (
        <>
          {/* ------------------------------------------------------ resumo */}
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge className="bg-primary-soft text-primary">
              Relatório: {isIncome ? "Proventos Recebidos" : "Negociação"}
            </Badge>
            {preview.period && (
              <span className="text-xs text-muted-foreground">
                {fmtDate(preview.period.from)} a {fmtDate(preview.period.to)}
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Stat label="Linhas" value={preview.counts.total} hint={`${preview.fileNames.length} arquivo${preview.fileNames.length > 1 ? "s" : ""}`} />
            {isIncome ? (
              <Stat label="Novos" value={preview.counts.new} hint={money(incomeTotal)} />
            ) : (
              <Stat label="Novas" value={preview.counts.new} hint={`${preview.counts.buys} compras · ${preview.counts.sells} vendas no arquivo`} />
            )}
            <Stat label={isIncome ? "Já importados" : "Já importadas"} value={preview.counts.imported} hint="serão ignorados" />
            <Stat label="Possíveis duplicatas" value={preview.counts.duplicate} hint="iguais a lançamentos existentes" />
            {isIncome ? (
              <Stat
                label="Não suportados"
                value={preview.counts.unsupported + preview.counts.parseErrors}
                hint="amortizações e afins; não serão importados"
              />
            ) : (
              <Stat label="Com erro" value={preview.counts.error + preview.counts.parseErrors} hint="não serão importadas" />
            )}
            <Stat label="Ativos novos" value={preview.assets.filter((a) => !a.exists).length} hint={`de ${preview.assets.length} no arquivo`} />
          </div>
          {isIncome && preview.counts.new > 0 && (
            <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
              {(["DIVIDEND", "JCP", "FII_INCOME", "INCOME_REFUND", "CAPITAL_RETURN"] as const)
                .filter((t) => preview.incomeByType[t] > 0)
                .map((t) => (
                  <Badge key={t}>
                    {TX_LABEL[t]}: <span className="num text-foreground">{money(preview.incomeByType[t])}</span>
                  </Badge>
                ))}
            </div>
          )}

          {/* --------------------------------------------------- corretoras */}
          <Card>
            <CardHeader
              title="2. Corretoras"
              description="Os nomes do arquivo foram agrupados por corretora. Confirme a conta de cada uma; a escolha fica memorizada."
            />
            <CardBody className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {preview.brokers.map((b) => (
                <div key={b.key} className="space-y-2 rounded-xl border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-medium">{b.name}</div>
                    <Badge>{b.rows} linhas</Badge>
                  </div>
                  <ul className="space-y-0.5 text-[11px] text-muted-foreground">
                    {b.rawNames.map((n) => (
                      <li key={n} className="truncate" title={n}>
                        {n}
                      </li>
                    ))}
                  </ul>
                  <Select
                    aria-label={`Conta para ${b.name}`}
                    value={b.accountId}
                    disabled={analyzing}
                    onChange={(e) => setAccount(b.key, e.target.value)}
                  >
                    {preview.accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                        {a.name !== a.brokerName ? ` (${a.brokerName})` : ""}
                      </option>
                    ))}
                    <option value="new">+ Criar conta: {b.name}</option>
                  </Select>
                  {b.accountId === "new" && <p className="text-[11px] text-muted-foreground">Uma conta nesta corretora será criada ao importar.</p>}
                </div>
              ))}
            </CardBody>
          </Card>

          {/* ------------------------------------------------------ ativos */}
          {preview.assets.length > 0 && (
            <Card>
              <CardHeader
                title="3. Ativos"
                description={
                  isIncome
                    ? "Ativos que ainda não existem serão cadastrados com o nome do relatório. Em “Rendimento”, a classe define o tipo: FII vira Rendimento de FII; as demais, Dividendo."
                    : "Códigos fracionários (final F) foram unidos ao código do lote: KLBN4F e KLBN4 viram um único ativo, KLBN4."
                }
              />
              <div className="overflow-x-auto pt-3">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                      <th className="px-4 py-2 font-medium sm:px-5">Ativo</th>
                      <th className="hidden px-3 py-2 font-medium md:table-cell">Códigos no arquivo</th>
                      <th className="px-3 py-2 font-medium">Classe</th>
                      <th className="hidden px-3 py-2 text-right font-medium sm:table-cell">{isIncome ? "A importar" : "Qtd. importada"}</th>
                      <th className="px-4 py-2 text-right font-medium sm:px-5">Situação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.assets.map((a) => {
                      const ov = overrides.assets?.[a.ticker];
                      return (
                        <tr key={a.ticker} className="border-b last:border-0">
                          <td className="px-4 py-2 sm:px-5">
                            <div className="font-semibold">{a.ticker}</div>
                            {a.exists ? (
                              <div className="max-w-56 truncate text-xs text-muted-foreground">{a.name}</div>
                            ) : (
                              <Input
                                aria-label={`Nome de ${a.ticker}`}
                                className="mt-1 h-8 max-w-56 text-xs"
                                value={ov?.name ?? a.name}
                                onChange={(e) => setAsset(a.ticker, { name: e.target.value })}
                              />
                            )}
                          </td>
                          <td className="hidden px-3 py-2 md:table-cell">
                            <div className="flex flex-wrap gap-1">
                              {a.rawCodes.map((c) => (
                                <Badge key={c}>{c}</Badge>
                              ))}
                            </div>
                          </td>
                          <td className="px-3 py-2">
                            {a.exists ? (
                              <ClassBadge assetClass={a.assetClass} />
                            ) : (
                              <Select
                                aria-label={`Classe de ${a.ticker}`}
                                className="h-8 min-w-32 text-xs"
                                value={ov?.assetClass ?? a.assetClass}
                                disabled={analyzing}
                                onChange={(e) => setAsset(a.ticker, { assetClass: e.target.value as AssetClass }, isIncome)}
                              >
                                {B3_CLASSES.map((c) => (
                                  <option key={c} value={c}>
                                    {ASSET_CLASS_LABEL[c]}
                                  </option>
                                ))}
                              </Select>
                            )}
                          </td>
                          <td className="num hidden px-3 py-2 text-right sm:table-cell">
                            {isIncome ? money(a.incomeTotal) : fmtQty(a.netQuantity)}
                          </td>
                          <td className="px-4 py-2 text-right sm:px-5">
                            {a.exists ? <Badge>Já cadastrado</Badge> : <Badge className="bg-primary-soft text-primary">Será cadastrado</Badge>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {/* --------------------------------------------- operações/proventos */}
          <Card>
            <CardHeader
              title={isIncome ? "4. Proventos" : "4. Operações"}
              description={
                isIncome
                  ? "Só os novos serão gravados, pelo valor líquido. A quantidade da B3 é conferida com a sua posição (aviso informativo, não bloqueia)."
                  : "Só as linhas novas serão gravadas. Vendas são conferidas contra a quantidade disponível na corretora, na data."
              }
            />
            <div className="flex flex-wrap gap-1.5 px-4 pt-3 sm:px-5" role="tablist" aria-label="Filtrar linhas">
              {FILTERS.map((s) => {
                const n = s === "all" ? preview.rows.length : preview.counts[s];
                if (s !== "all" && n === 0) return null;
                return (
                  <button
                    key={s}
                    role="tab"
                    aria-selected={filter === s}
                    onClick={() => {
                      setFilter(s);
                      setShowAll(false);
                    }}
                    className={cn(
                      "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                      filter === s ? "border-primary bg-primary-soft text-primary" : "text-muted-foreground hover:bg-muted",
                    )}
                  >
                    {s === "all" ? "Todas" : STATUS[s].label} · {n}
                  </button>
                );
              })}
            </div>

            {/* tabela (md+) */}
            <div className="hidden overflow-x-auto pt-3 md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                    <th className="px-5 py-2 font-medium">{isIncome ? "Pagamento" : "Data"}</th>
                    <th className="px-3 py-2 font-medium">{isIncome ? "Evento" : "Tipo"}</th>
                    <th className="px-3 py-2 font-medium">Ativo</th>
                    <th className="px-3 py-2 font-medium">Corretora</th>
                    <th className="px-3 py-2 text-right font-medium">Qtd.</th>
                    <th className="px-3 py-2 text-right font-medium">{isIncome ? "Por cota" : "Preço"}</th>
                    <th className="px-3 py-2 text-right font-medium">{isIncome ? "Líquido" : "Valor"}</th>
                    <th className="px-5 py-2 text-right font-medium">Situação</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((r) => (
                    <tr key={r.id} className={cn("border-b align-top last:border-0", r.status !== "new" && "text-muted-foreground")}>
                      <td className="num px-5 py-2">{fmtDate(r.date)}</td>
                      <td className="px-3 py-2">{isIncome ? eventLabel(r) : r.type === "BUY" ? "Compra" : "Venda"}</td>
                      <td className="px-3 py-2">
                        <span className="font-medium text-foreground">{r.ticker}</span>
                        {r.rawCode !== r.ticker && <span className="ml-1 text-[11px] text-muted-foreground">({r.rawCode})</span>}
                      </td>
                      <td className="px-3 py-2">{brokerName.get(r.instKey) ?? "—"}</td>
                      <td className="num px-3 py-2 text-right">{fmtQty(r.quantity)}</td>
                      <td className="num px-3 py-2 text-right">{fmtPrice(r.price)}</td>
                      <td className="num px-3 py-2 text-right">{money(r.value)}</td>
                      <td className="max-w-72 px-5 py-2 text-right">
                        <StatusBadge status={r.status} />
                        <RowNotes r={r} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* cards (mobile) */}
            <ul className="divide-y pt-3 md:hidden">
              {visibleRows.map((r) => (
                <li key={r.id} className="space-y-1 px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-semibold">{r.ticker}</span>
                      {r.rawCode !== r.ticker && <span className="ml-1 text-[11px] text-muted-foreground">({r.rawCode})</span>}
                      <span className="ml-2 text-xs text-muted-foreground">
                        {isIncome ? eventLabel(r) : r.type === "BUY" ? "Compra" : "Venda"}
                      </span>
                    </div>
                    <StatusBadge status={r.status} />
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>
                      {fmtDate(r.date)} · {brokerName.get(r.instKey) ?? "—"}
                    </span>
                    <span className="num">
                      {fmtQty(r.quantity)} × {fmtPrice(r.price)} = <span className="text-foreground">{money(r.value)}</span>
                    </span>
                  </div>
                  <RowNotes r={r} />
                </li>
              ))}
            </ul>

            {rows.length > visibleRows.length && (
              <div className="border-t px-4 py-3 text-center sm:px-5">
                <Button variant="ghost" size="sm" onClick={() => setShowAll(true)}>
                  Mostrar todas ({rows.length})
                </Button>
              </div>
            )}
            {rows.length === 0 && <p className="px-5 py-6 text-center text-sm text-muted-foreground">Nenhuma linha neste filtro.</p>}

            {preview.parseErrors.length > 0 && (
              <div className="border-t px-4 py-3 sm:px-5">
                <h3 className="mb-1 text-xs font-semibold">Linhas não lidas</h3>
                <ul className="space-y-0.5 text-xs text-muted-foreground">
                  {preview.parseErrors.map((e) => (
                    <li key={`${e.file}:${e.line}`}>
                      {preview.fileNames.length > 1 && `${e.file} · `}Linha {e.line}: {e.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>

          {/* ------------------------------------------- aportes + confirmar */}
          <Card>
            {!isIncome && (
              <CardHeader
                title="5. Saldo em corretora"
                description="O arquivo não traz depósitos. Para o saldo não ficar negativo, serão criados aportes apenas nos dias em que faltaria dinheiro."
              />
            )}
            <CardBody>
              {!isIncome &&
                (preview.deposits.length ? (
                  <>
                    <div className="mb-2 text-sm">
                      {preview.deposits.length} aportes automáticos ·{" "}
                      <span className="num font-semibold">{money(preview.deposits.reduce((s, d) => s + d.amount, 0))}</span>
                    </div>
                    <details className="text-xs text-muted-foreground">
                      <summary className="cursor-pointer select-none">Ver aportes</summary>
                      <ul className="mt-2 grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
                        {preview.deposits.map((d, i) => (
                          <li key={i} className="num flex justify-between gap-2 rounded-lg bg-muted px-2 py-1">
                            <span>
                              {fmtDate(d.date)} · {brokerName.get(d.brokerKey)}
                            </span>
                            <span className="text-foreground">{money(d.amount)}</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">Nenhum aporte necessário: o saldo existente cobre as compras.</p>
                ))}

              <div className={cn("flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between", !isIncome && "mt-5 border-t pt-4")}>
                <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden />
                  {isIncome
                    ? "Valores líquidos, como no extrato: o IR retido do JCP não é lançado separadamente. Os proventos somam ao saldo da corretora."
                    : "Sem taxas no arquivo: corretagem entra como zero. Bonificações e desdobramentos não fazem parte deste relatório."}
                </p>
                <div className="flex gap-2">
                  <Button variant="ghost" onClick={() => reset()} disabled={committing}>
                    Cancelar
                  </Button>
                  <Button onClick={commit} disabled={committing || analyzing || preview.counts.new === 0}>
                    {committing && <Loader2 className="h-4 w-4 animate-spin" />}
                    Importar {preview.counts.new} {noun(preview.counts.new)}
                  </Button>
                </div>
              </div>
            </CardBody>
          </Card>
        </>
      )}
    </>
  );
}

function UndoButton({
  batchId,
  onDone,
  variant = "ghost",
  label = "Desfazer",
}: {
  batchId: string;
  onDone?: () => void;
  variant?: "ghost" | "outline";
  label?: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      variant={variant}
      size={variant === "ghost" ? "sm" : "md"}
      disabled={pending}
      onClick={() => {
        if (!window.confirm("Desfazer esta importação? Os lançamentos criados por ela serão excluídos.")) return;
        start(async () => {
          const res = await undoImportAction(batchId);
          if (!res.ok) return void toast.error(res.error);
          toast.success(`Importação desfeita: ${res.data.removed} lançamentos removidos`);
          onDone?.();
          router.refresh();
        });
      }}
    >
      {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Undo2 className="h-4 w-4" />}
      {label}
    </Button>
  );
}

export function PastImports({
  batches,
}: {
  batches: {
    id: string;
    source: string;
    fileName: string;
    portfolio: string;
    createdAt: string;
    imported: number;
    skipped: number;
    depositsCreated: number;
  }[];
}) {
  if (!batches.length) return null;
  return (
    <Card>
      <CardHeader title="Importações anteriores" description="Desfazer remove os lançamentos (e aportes automáticos) daquela importação." />
      <ul className="divide-y pt-3">
        {batches.map((b) => (
          <li key={b.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div className="flex min-w-0 items-start gap-3">
              <History className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge>{SOURCE_LABEL[b.source] ?? b.source}</Badge>
                  <span className="truncate text-sm font-medium">{b.fileName}</span>
                </div>
                <div className="text-xs text-muted-foreground">
                  {dateTime(b.createdAt)} · {b.portfolio} · {b.imported} importados
                  {b.skipped > 0 && ` · ${b.skipped} ignorados`}
                  {b.depositsCreated > 0 && ` · ${b.depositsCreated} aportes`}
                </div>
              </div>
            </div>
            <UndoButton batchId={b.id} />
          </li>
        ))}
      </ul>
    </Card>
  );
}
