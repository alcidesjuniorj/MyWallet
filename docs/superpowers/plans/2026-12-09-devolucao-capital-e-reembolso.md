# Devolução de capital e Reembolso de provento — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Adicionar os tipos `CAPITAL_RETURN` (reduz custo, entra no saldo, não é provento) e `INCOME_REFUND` (provento próprio do aluguel), com lançamento manual e importação da B3.

**Architecture:** Dois valores novos no enum `TransactionType`; o motor puro (`src/lib/finance`) trata cada um explicitamente; constantes de rótulo/grupo/série alimentam listas, filtros e gráficos; o parser de proventos da B3 passa a mapear "Reembolso", "Amortização" e "Restituição de Capital".

**Tech Stack:** Next.js 15, Prisma 6 + PostgreSQL, decimal.js, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-09-devolucao-capital-e-reembolso-design.md`

## Global Constraints

- Nomes: `CAPITAL_RETURN` = "Devolução de capital" (grupo `corporate`); `INCOME_REFUND` = "Reembolso de provento" (grupo `income`, série `var(--series-6)`).
- Custo da posição nunca negativo; excedente da devolução vira lucro realizado.
- `CAPITAL_RETURN` fora de `INCOME_TYPES`, `INCOME_SERIES`, `incomeByMonth`, `incomeTotal` e da aba Proventos da carteira.
- "Amortização" de ativo `FIXED_INCOME` continua "não suportado".
- Migração: `prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script`, arquivo UTF-8 sem BOM, `migrate deploy`, `generate`; parar o dev server antes do `generate`. `schema.prisma` tem CRLF: editar com a ferramenta Edit.
- Testes manuais só no usuário demo (`demo@mywallet.dev`).

## Review Focus

1. Devolução em ativo em USD (fx ≠ 1): `totalCostBase` deve cair `amount × fx`; o saldo em USD sobe `amount`.
2. Devolução depois de zerar a posição e antes de recomprar: tudo vira lucro realizado com advertência; a recompra começa com custo limpo.
3. Editar uma operação existente trocando o tipo para Devolução de capital: `amount` gravado, `quantity`/`unitPrice`/`ratio` zerados.
4. Reembolso com quantidade "-" na B3: nenhum aviso de quantidade/"sem posição".
5. Reimportar os arquivos já importados: linhas antes "não suportado" entram como Nova; as já gravadas continuam "Já importado".

---

### Task 1: Enum, tipos e constantes

**Files:**
- Modify: `prisma/schema.prisma` (enum `TransactionType`, após `BONUS`)
- Create: `prisma/migrations/20261209120000_devolucao_capital_reembolso/migration.sql`
- Modify: `src/lib/finance/types.ts` (`TxType`, `INCOME_TYPES`)
- Modify: `src/lib/constants.ts` (`TX_LABEL`, `TX_GROUP`, `INCOME_SERIES`)
- Test: `tests/unit/finance.test.ts`

**Interfaces:**
- Produces: `TxType` inclui `"CAPITAL_RETURN" | "INCOME_REFUND"`; `INCOME_TYPES` inclui `INCOME_REFUND` (não `CAPITAL_RETURN`); `TX_LABEL.CAPITAL_RETURN = "Devolução de capital"`, `TX_LABEL.INCOME_REFUND = "Reembolso de provento"`; `TX_GROUP.CAPITAL_RETURN = "corporate"`, `TX_GROUP.INCOME_REFUND = "income"`; `INCOME_SERIES` ganha `{ type: "INCOME_REFUND", color: "var(--series-6)" }` no fim.

- [ ] **Step 1: Teste**

```ts
describe("tipos novos", () => {
  it("classificação", () => {
    expect(INCOME_TYPES).toContain("INCOME_REFUND");
    expect(INCOME_TYPES).not.toContain("CAPITAL_RETURN");
    expect(TX_GROUP.CAPITAL_RETURN).toBe("corporate");
    expect(TX_GROUP.INCOME_REFUND).toBe("income");
    expect(TX_LABEL.CAPITAL_RETURN).toBe("Devolução de capital");
    expect(INCOME_SERIES.map((s) => s.type)).toContain("INCOME_REFUND");
    expect(INCOME_SERIES.map((s) => s.type)).not.toContain("CAPITAL_RETURN");
  });
});
```

- [ ] **Step 2:** `npx vitest run tests/unit/finance.test.ts` → FAIL.
- [ ] **Step 3:** Editar o enum, gerar a migração (`ALTER TYPE "TransactionType" ADD VALUE ...` ×2), `migrate deploy`, `generate`; atualizar `types.ts` e `constants.ts`.
- [ ] **Step 4:** `npx vitest run` → PASS; `npx tsc --noEmit` → indica os `Record<TransactionType, …>` incompletos; completar.
- [ ] **Step 5:** Commit `"Tipos Devolução de capital e Reembolso de provento"`.

### Task 2: Motor de cálculo

**Files:**
- Modify: `src/lib/finance/position.ts`, `src/lib/finance/cash.ts`
- Test: `tests/unit/position.test.ts`, `tests/unit/finance.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces: `computePosition` trata `CAPITAL_RETURN`; `cashEffect(CAPITAL_RETURN) = +amount`. `INCOME_REFUND` funciona sem código extra (via `INCOME_TYPES`).

- [ ] **Step 1: Testes** (helper `tx` já existe em `position.test.ts`)

```ts
it("devolução de capital reduz custo e mantém quantidade", () => {
  const pos = computePosition([tx({ type: "BUY", quantity: 100, unitPrice: 10 }), tx({ type: "CAPITAL_RETURN", amount: 150 })]);
  expect(pos.quantity.toNumber()).toBe(100);
  expect(pos.totalCost.toNumber()).toBe(850);
  expect(pos.avgPrice.toNumber()).toBe(8.5);
  expect(pos.income.toNumber()).toBe(0);
  expect(pos.realizedPnL.toNumber()).toBe(0);
});
it("devolução acima do custo zera o custo e o excedente é lucro realizado", () => {
  const pos = computePosition([tx({ type: "BUY", quantity: 10, unitPrice: 10 }), tx({ type: "CAPITAL_RETURN", amount: 130 })]);
  expect(pos.totalCost.toNumber()).toBe(0);
  expect(pos.realizedPnL.toNumber()).toBe(30);
});
it("devolução sem posição vira lucro realizado com advertência", () => {
  const pos = computePosition([tx({ type: "CAPITAL_RETURN", amount: 20 })]);
  expect(pos.realizedPnL.toNumber()).toBe(20);
  expect(pos.warnings.length).toBe(1);
});
it("devolução em USD reduz o custo em reais pelo câmbio", () => {
  const pos = computePosition([tx({ type: "BUY", quantity: 10, unitPrice: 10, fxRate: 5 }), tx({ type: "CAPITAL_RETURN", amount: 20, fxRate: 5 })]);
  expect(pos.totalCost.toNumber()).toBe(80);
  expect(pos.totalCostBase.toNumber()).toBe(400);
});
it("reembolso de provento soma em proventos", () => {
  const pos = computePosition([tx({ type: "BUY", quantity: 10, unitPrice: 10 }), tx({ type: "INCOME_REFUND", amount: 7 })]);
  expect(pos.income.toNumber()).toBe(7);
  expect(pos.totalCost.toNumber()).toBe(100);
});
```

Em `finance.test.ts`: `cashEffect` de `CAPITAL_RETURN` amount 150 → 150; `incomeTotal` ignora `CAPITAL_RETURN` e soma `INCOME_REFUND`; `incomeByMonth` põe `INCOME_REFUND` na chave própria.

- [ ] **Step 2:** `npx vitest run` → FAIL nos de devolução.
- [ ] **Step 3:** `case "CAPITAL_RETURN"`: `a = amount`; se `a ≤ cost`: `cost -= a`, `costBase -= a×fx`; senão `realized += a − cost`, `realizedBase += a×fx − costBase`, custo e custoBase = 0; se `qty` = 0 empurrar advertência `"Devolução de capital em <data> sem posição"`. `cashEffect`: `+amount`.
- [ ] **Step 4:** `npx vitest run` → PASS.
- [ ] **Step 5:** Commit `"Cálculo da devolução de capital"`.

### Task 3: Importação de Proventos da B3

**Files:**
- Modify: `src/lib/import/b3-proventos.ts` (`B3IncomeKind`, `incomeKindOf`, `incomeTxType`)
- Modify: `src/lib/import/types.ts` (`IncomeTxType`)
- Modify: `src/server/import/b3-proventos-import.ts`, `src/server/import/b3-import.ts:185`
- Modify: `src/components/import/import-wizard.tsx:181,342`
- Test: `tests/unit/import-b3-proventos.test.ts`

**Interfaces:**
- Produces: `B3IncomeKind = "DIVIDEND" | "JCP" | "INCOME" | "REFUND" | "CAPITAL_RETURN" | "UNSUPPORTED"`; `IncomeTxType = "DIVIDEND" | "JCP" | "FII_INCOME" | "INCOME_REFUND" | "CAPITAL_RETURN"`; `incomeTxType(kind, assetClass): IncomeTxType | null` devolve `null` para `CAPITAL_RETURN` em `FIXED_INCOME`.

- [ ] **Step 1: Testes**

```ts
expect(incomeKindOf("Reembolso")).toBe("REFUND");
expect(incomeKindOf("Amortização")).toBe("CAPITAL_RETURN");
expect(incomeKindOf("RESTITUIÇÃO DE CAPITAL")).toBe("CAPITAL_RETURN");
expect(incomeKindOf("Leilão de Fração")).toBe("UNSUPPORTED");
expect(incomeTxType("REFUND", "STOCK_BR")).toBe("INCOME_REFUND");
expect(incomeTxType("CAPITAL_RETURN", "FII")).toBe("CAPITAL_RETURN");
expect(incomeTxType("CAPITAL_RETURN", "FIXED_INCOME")).toBeNull();
```

E ajustar o teste existente que esperava "Amortização" → `UNSUPPORTED`. Linha de parser com quantidade "-" e evento "Reembolso" → linha válida, `quantity` "0".

- [ ] **Step 2:** `npx vitest run tests/unit/import-b3-proventos.test.ts` → FAIL.
- [ ] **Step 3:** Parser e tipos. No motor: linha cujo `txType` é `null` (UNSUPPORTED ou amortização de renda fixa) fica `"unsupported"` com mensagem `"<evento>" não é importado para este tipo de ativo.` (renda fixa) ou a atual (demais); `REFUND` pula `checkIncomeQuantity`; `incomeByType` inicia com as 5 chaves. Wizard: `incomeTotal` soma só os tipos de provento (exclui `CAPITAL_RETURN`); a lista de totais mostra todas as chaves > 0 com `TX_LABEL`. `commitProventos` grava `type: txType`, `amount: netValue`, `quantity: 0` para os dois tipos (já é o comportamento).
- [ ] **Step 4:** `npx vitest run` → PASS; `npx tsc --noEmit` limpo.
- [ ] **Step 5:** Commit `"Importação de Reembolso, Amortização e Restituição de Capital da B3"`.

### Task 4: Lançamento manual, listas e juntar contas

**Files:**
- Modify: `src/components/transactions/transaction-form.tsx` (`INCOME_TYPES` local + `INCOME_REFUND`; `EVENT_TYPES` + `CAPITAL_RETURN`; campo Valor; resumo)
- Modify: `src/server/actions/transactions.ts` (validação e gravação de `amount`)
- Modify: `src/app/(app)/carteiras/[id]/page.tsx:218` (usar `INCOME_TYPES` de `@/lib/finance/types`)
- Modify: `src/lib/broker-merge.ts:27`
- Test: `tests/unit/broker-merge.test.ts`

**Interfaces:**
- Consumes: Task 1 constantes.

- [ ] **Step 1: Teste** em `broker-merge.test.ts`: duas `CAPITAL_RETURN` iguais (ativo, data, amount 7.3, uma importada) → 1 duplicata, manual preselecionada; idem `INCOME_REFUND`.
- [ ] **Step 2:** `npx vitest run tests/unit/broker-merge.test.ts` → FAIL.
- [ ] **Step 3:** `broker-merge`: usar `INCOME_TYPES` de `finance/types` + `CAPITAL_RETURN` na chave por valor. Formulário: para `CAPITAL_RETURN` mostrar campo "Valor recebido" (`amount`), sem IR; resumo `total = amount`, texto "Entra no saldo e reduz o custo da posição"; hint do tipo Evento passa a "Desdobro, grupamento, bonificação, devolução de capital". Action: exigir `amount > 0` também quando `type === "CAPITAL_RETURN"` e gravar `amount` nesse caso; `taxes` 0. Aba Proventos da carteira: filtrar por `INCOME_TYPES`.
- [ ] **Step 4:** `npx vitest run` → PASS; `npx tsc --noEmit`; `npx eslint src tests`.
- [ ] **Step 5:** Verificação no demo (script tsx com `--conditions=react-server` + stub de `server-only`): lançar `CAPITAL_RETURN` via `saveTransactionAction` num FII, conferir custo/saldo pela visão da carteira; editar para outro tipo e voltar (Review Focus 3); importar um xlsx sintético com "Reembolso" (qtd "-"), "Amortização" de FII e reimportar (Review Focus 4 e 5); limpar.
- [ ] **Step 6:** README: bullet de Devolução de capital e Reembolso; `npm run build` (dev server parado e religado). Commit `"Lançamento manual de devolução de capital e reembolso"`.
