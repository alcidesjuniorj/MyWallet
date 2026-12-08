# Junção de contas, cadastro de corretora e indicadores de ativos — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Entregar três coisas:
- juntar duas contas de corretora sem duplicar lançamentos;
- acrescentar CNPJ e Observação à conta de corretora;
- acrescentar CNPJ e os indicadores P/L, P/VP e DY (automáticos, com correção manual) aos ativos, com comparação na tela de Ativos.

**Architecture:**
- Regras puras em `src/lib`: CNPJ, aplicabilidade e cálculo de indicadores, detecção de duplicatas. Todas são testadas com Vitest.
- Server actions em `src/server/actions` usam o Prisma.
- Os indicadores automáticos são buscados dentro de `refreshQuotes`, com TTL de 24 h, e ficam na nova tabela 1:1 `AssetFundamentals`.

**Tech Stack:** Next.js 15 (App Router, Server Actions), Prisma 6, PostgreSQL 16, zod, Vitest, Tailwind v4, lucide-react.

**Spec:** `docs/superpowers/specs/2026-12-08-corretoras-e-indicadores-design.md`

## Global Constraints

- **Migration:** `npx prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script`.
  - Gravar o arquivo como UTF-8 **sem BOM** em `prisma/migrations/20261208120000_corretoras_indicadores/migration.sql`.
  - Aplicar com `npx prisma migrate deploy`.
  - Parar o dev server antes de `prisma generate` ou do build, e religá-lo depois.
- **Dados:** testes manuais só no usuário `demo@mywallet.dev` / `demo1234`. **Nunca alterar dados de outro usuário.** A junção Toro→Santander é feita pelo usuário, pela tela.
- **Yahoo:** é uma fonte não oficial. Qualquer falha devolve `null` e mantém o último valor. Nunca lançar exceção para a tela.
- **CNPJ:** guardado só com os 14 dígitos e exibido como `00.000.000/0000-00`. Valores inválidos são recusados com a mensagem "CNPJ inválido".
- **Tamanhos:** observação da conta com até 2000 caracteres.
- **Indicadores:**
  - DY é guardado **em percentual** (ex.: 7.95), porque `percent()` recebe percentual;
  - P/L e P/VP aparecem com 2 casas;
  - não são mascarados pela privacidade.
- **Textos da interface:** em português.
- **Git:** trabalhar na branch `feature/corretoras-indicadores`. Fazer commit só quando o usuário pedir.
- **Pronto quando:** `npx tsc --noEmit`, `npx eslint src tests` e `npx vitest run` passam ao fim de cada tarefa, e `npm run build` passa ao fim do plano.

## Review Focus

1. **Junção com `deleteIds` forjado.** Um id que não está entre as duplicatas calculadas no servidor, ou que pertence a outra conta ou usuário, deve ser recusado sem alterar nada. Verificado na Task 4, Step 3, item 3.
2. **Duplicata repetida.** Duas cópias idênticas na origem contra uma no destino formam **um** par só; a segunda cópia da origem é movida normalmente. Teste em `findMergeDuplicates` (Task 3).
3. **Yahoo sem resposta ou com valores absurdos.** Respostas nulas, `NaN`, negativas ou `Infinity` em P/L e P/VP viram `null`. O DY fica `null` quando o preço for 0 ou não houver preço. Testes em `sanitizeRatio` e `dyFromDividends` (Task 2).
4. **Campo manual apagado.** Um campo manual vazio volta a mostrar o valor automático, e "0" é um valor manual válido. Teste em `effectiveIndicator` (Task 2).
5. **Ordenação com valores vazios.** Ativos sem o indicador ficam no fim, tanto em ordem crescente quanto decrescente. Teste em `compareIndicator` (Task 2).

---

### Task 1: CNPJ — utilitário puro

**Files:**
- Create: `src/lib/cnpj.ts`
- Test: `tests/unit/cnpj.test.ts`

**Interfaces:**
- Produces:
  - `onlyDigits(v: string): string`;
  - `isValidCnpj(v: string): boolean` (aceita o valor com ou sem máscara);
  - `formatCnpj(digits: string | null | undefined): string` (devolve `""` para vazio e o próprio valor se não tiver 14 dígitos);
  - `cnpjField`: um `z` schema opcional que transforma em dígitos e devolve `null` para vazio, com a mensagem de erro "CNPJ inválido".

- [ ] **Step 1: Escrever o teste com falha**

```ts
expect(isValidCnpj("33.000.167/0001-01")).toBe(true);   // Petrobras
expect(isValidCnpj("33000167000101")).toBe(true);
expect(isValidCnpj("33.000.167/0001-02")).toBe(false);  // dígito errado
expect(isValidCnpj("11111111111111")).toBe(false);      // todos iguais
expect(isValidCnpj("123")).toBe(false);
expect(formatCnpj("33000167000101")).toBe("33.000.167/0001-01");
expect(formatCnpj(null)).toBe("");
expect(cnpjField.parse("")).toBeNull();
expect(cnpjField.parse("33.000.167/0001-01")).toBe("33000167000101");
expect(cnpjField.safeParse("33.000.167/0001-02").success).toBe(false);
```

- [ ] **Step 2:** rodar `npx vitest run tests/unit/cnpj.test.ts`. Esperado: FAIL (módulo não existe).
- [ ] **Step 3:** implementar em `src/lib/cnpj.ts` com o algoritmo padrão dos dígitos verificadores (pesos 5..2,9..2 e 6..2,9..2).
- [ ] **Step 4:** rodar o teste. Esperado: PASS.

### Task 2: Indicadores — regras puras

**Files:**
- Create: `src/lib/fundamentals.ts`
- Test: `tests/unit/fundamentals.test.ts`

**Interfaces:**
- Produces:
  - **Tipos:** `type Indicator = "pe" | "pb" | "dy"`.
  - **Aplicabilidade:**
    - `INDICATORS_BY_CLASS: Record<AssetClass, Indicator[]>`:
      - `STOCK_BR`, `BDR` e `STOCK_US` → `["pe","pb","dy"]`;
      - `FII` e `REIT` → `["pb","dy"]`;
      - `ETF_BR` e `ETF_US` → `["dy"]`;
      - `CRYPTO` e `FIXED_INCOME` → `[]`.
    - `appliesTo(c: AssetClass, i: Indicator): boolean`.
    - `CNPJ_CLASSES: AssetClass[] = ["STOCK_BR","FII","ETF_BR","BDR"]`.
  - **Saneamento:**
    - `sanitizeRatio(v: unknown): number | null` devolve número finito > 0 ou `null`;
    - `dyFromDividends(divs: { date: Date; amount: number }[], price: number | null, now: Date): number | null` soma os dividendos dos 365 dias anteriores a `now`, divide pelo preço e multiplica por 100. Devolve `null` se o preço não for > 0 ou se não houver dividendos no período.
  - **Escolha manual/automático:** `effectiveIndicator(auto: number | null, autoAt: Date | null, manual: number | null, manualAt: Date | null): { value: number; source: "auto" | "manual"; at: Date | null } | null`. O manual prevalece sempre que não for `null`.
  - **Ordenação:** `compareIndicator(a: number | null, b: number | null, dir: "asc" | "desc"): number`. `null` vai sempre para o fim.

- [ ] **Step 1: Escrever o teste com falha**

```ts
expect(appliesTo("FII", "pe")).toBe(false);
expect(appliesTo("FII", "pb")).toBe(true);
expect(INDICATORS_BY_CLASS.CRYPTO).toEqual([]);
expect(sanitizeRatio(8.19)).toBe(8.19);
for (const bad of [null, undefined, NaN, -3, 0, Infinity, "x"]) expect(sanitizeRatio(bad)).toBeNull();
const now = new Date("2026-12-08");
const divs = [
  { date: new Date("2026-11-01"), amount: 0.3 },
  { date: new Date("2026-03-01"), amount: 0.5 },
  { date: new Date("2025-11-01"), amount: 9 },   // fora dos 12 meses
];
expect(dyFromDividends(divs, 10, now)).toBeCloseTo(8, 6);
expect(dyFromDividends(divs, 0, now)).toBeNull();
expect(dyFromDividends(divs, null, now)).toBeNull();
expect(dyFromDividends([], 10, now)).toBeNull();
const at = new Date("2026-12-01");
expect(effectiveIndicator(5, at, null, null)).toEqual({ value: 5, source: "auto", at });
expect(effectiveIndicator(5, at, 0, at)?.source).toBe("manual");    // 0 manual é válido
expect(effectiveIndicator(null, null, null, null)).toBeNull();
expect([3, null, 1].sort((a, b) => compareIndicator(a, b, "asc"))).toEqual([1, 3, null]);
expect([3, null, 1].sort((a, b) => compareIndicator(a, b, "desc"))).toEqual([3, 1, null]);
```

- [ ] **Step 2:** rodar `npx vitest run tests/unit/fundamentals.test.ts`. Esperado: FAIL.
- [ ] **Step 3:** implementar `src/lib/fundamentals.ts`. O arquivo importa apenas tipos de `@prisma/client`, sem `server-only`, porque também é usado no cliente.
- [ ] **Step 4:** rodar o teste. Esperado: PASS.

### Task 3: Schema, migration e duplicatas da junção

**Files:**
- Modify: `prisma/schema.prisma`:
  - `BrokerAccount`: adicionar `cnpj String?` e `notes String?`;
  - `Asset`: adicionar `cnpj String?` e `fundamentals AssetFundamentals?`;
  - novo modelo `AssetFundamentals`.
- Create: `prisma/migrations/20261208120000_corretoras_indicadores/migration.sql`
- Create: `src/lib/broker-merge.ts`
- Test: `tests/unit/broker-merge.test.ts`

**Interfaces:**
- **Produces (schema):**

```prisma
model AssetFundamentals {
  assetId         String    @id
  asset           Asset     @relation(fields: [assetId], references: [id], onDelete: Cascade)
  peAuto          Decimal?  @db.Decimal(14, 4)
  pbAuto          Decimal?  @db.Decimal(14, 4)
  dyAuto          Decimal?  @db.Decimal(14, 4)
  autoFetchedAt   DateTime?
  peManual        Decimal?  @db.Decimal(14, 4)
  pbManual        Decimal?  @db.Decimal(14, 4)
  dyManual        Decimal?  @db.Decimal(14, 4)
  manualUpdatedAt DateTime?
}
```

- **Produces (`src/lib/broker-merge.ts`, puro):**

```ts
export interface MergeTx { id: string; assetId: string | null; type: TransactionType; date: string /*YYYY-MM-DD*/;
  quantity: number; unitPrice: number; amount: number; imported: boolean }
export interface MergeDuplicate { source: MergeTx; target: MergeTx; deleteId: string; preselected: boolean }
export function findMergeDuplicates(source: MergeTx[], target: MergeTx[]): MergeDuplicate[]
```

- **Regras de `findMergeDuplicates`:**
  - **Chave de comparação:**
    - compra e venda: `assetId|type|date|quantity|unitPrice`;
    - proventos: `assetId|type|date|amount`;
    - outros tipos (depósito, saque, eventos) são ignorados;
    - números arredondados a 8 casas.
  - **Pareamento:** 1 para 1, na ordem. Cada lançamento de destino casa com no máximo um da origem.
  - **Qual apagar:** se só uma das cópias for `imported`, `deleteId` é a outra (a manual) e `preselected = true`. Senão, `deleteId = source.id` e `preselected = false`.

- [ ] **Step 1: Escrever o teste com falha**

```ts
const base = { assetId: "gare", type: "BUY" as const, date: "2026-03-27", quantity: 100, unitPrice: 8.47, amount: 0 };
const src = [{ ...base, id: "t1", imported: false }, { ...base, id: "t2", imported: false }, { ...base, id: "t3", type: "DEPOSIT" as const, assetId: null, imported: true }];
const dst = [{ ...base, id: "s1", imported: true }];
const d = findMergeDuplicates(src, dst);
expect(d).toHaveLength(1);                         // pareamento 1:1
expect(d[0]).toMatchObject({ deleteId: "t1", preselected: true });
expect(findMergeDuplicates([{ ...base, id: "a", imported: true }], [{ ...base, id: "b", imported: true }])[0])
  .toMatchObject({ deleteId: "a", preselected: false });
expect(findMergeDuplicates([{ ...base, id: "a", imported: false, unitPrice: 8.48 }], dst)).toEqual([]);
```

- [ ] **Step 2:** rodar `npx vitest run tests/unit/broker-merge.test.ts`. Esperado: FAIL.
- [ ] **Step 3:** implementar `findMergeDuplicates`.
- [ ] **Step 4:** rodar o teste. Esperado: PASS.
- [ ] **Step 5:** editar o schema, parar o dev server e gerar a migration com o comando das Global Constraints (sem BOM).
  - Rodar `npx prisma migrate deploy` e `npx prisma generate`.
  - Esperado: "All migrations have been successfully applied".
- [ ] **Step 6:** religar o dev server em segundo plano (`npm run dev`) e rodar `npx tsc --noEmit`. Esperado: sem erros.

### Task 4: Corretora — CNPJ, Observação e junção de contas

**Files:**
- Modify: `src/server/actions/brokers.ts`:
  - acrescentar `cnpj` e `notes` em `linkBrokerAction` e `updateBrokerAccountAction`;
  - criar as novas actions.
- Modify: `src/components/brokers/broker-dialogs.tsx`:
  - campos novos em `LinkBrokerButton` e no diálogo de edição de `BrokerAccountActions`;
  - novo item "Juntar com outra conta…".
- Create: `src/components/brokers/merge-dialog.tsx`
- Modify: `src/app/(app)/corretoras/page.tsx`:
  - exibir o CNPJ formatado e as 2 primeiras linhas da observação (`line-clamp-2`, `whitespace-pre-line`);
  - passar a lista de contas para o diálogo de junção;
  - passar `cnpj` do catálogo para o `LinkBrokerButton`.

**Interfaces:**
- **Consumes:** `cnpjField`, `formatCnpj` (Task 1); `findMergeDuplicates`, `MergeTx`, `MergeDuplicate` (Task 3).
- **Produces:**
  - `previewMergeAction(sourceId: string, targetId: string): Promise<{ error?: string; moved?: number; aliases?: string[]; duplicates?: MergeDuplicate[] }>`.
  - `mergeBrokerAccountsAction(sourceId: string, targetId: string, deleteIds: string[]): Promise<ActionState>`.
    - **Validação:**
      - as duas contas devem ser do usuário e diferentes;
      - cada `deleteId` deve estar no `deleteId` das duplicatas **recalculadas no servidor**;
      - qualquer violação devolve `{ error }` e não altera nada.
    - **Transação Prisma, nesta ordem:**
      1. apagar os `deleteIds`;
      2. mover os lançamentos (`updateMany`);
      3. mover os aliases (`updateMany`);
      4. mesclar os dados da conta: observação anexada com `"\n\n"`; CNPJ e número da conta só se o destino estiver vazio;
      5. apagar a origem.
    - **Depois da transação:** `revalidatePath("/", "layout")`.
- **Textos:**
  - título do diálogo: "Juntar contas";
  - botão: "Juntar contas";
  - aviso: "Os lançamentos de {origem} passam para {destino} e {origem} é excluída. Não é possível desfazer.";
  - seção: "Possíveis duplicatas", com uma caixa por par: "Excluir cópia lançada à mão" ou "Excluir cópia da origem".

- [ ] **Step 1:** implementar as actions e o diálogo. O diálogo chama `previewMergeAction` quando o destino muda e mostra as contagens e as duplicatas, já marcadas conforme `preselected`.
- [ ] **Step 2:** rodar `npx tsc --noEmit; npx eslint src tests; npx vitest run`. Esperado: tudo passa.
- [ ] **Step 3: Verificar no usuário demo** com um script `tsx` no scratchpad (`$env:NODE_OPTIONS="--conditions=react-server"`, chamando a lógica do servidor) ou pela tela:
  1. criar duas contas de teste e lançar a mesma compra nas duas, uma manual e outra com `importBatchId` de um lote de teste;
  2. o preview deve mostrar 1 duplicata `preselected` apontando para a manual;
  3. `mergeBrokerAccountsAction` com um `deleteId` inventado deve devolver erro e manter as duas contas intactas;
  4. com o `deleteId` correto: a origem some, o destino tem os lançamentos sem a cópia e os aliases passam para o destino;
  5. remover os dados de teste.
- [ ] **Step 4:** CNPJ e Observação: editar uma conta do demo com um CNPJ válido (salva e aparece formatado no card) e com um inválido (mostra "CNPJ inválido").

### Task 5: Indicadores automáticos pelo Yahoo

**Files:**
- Modify: `src/lib/quotes/providers.ts`: adicionar `yahooFundamentals` e `yahooDividends`.
- Create: `src/lib/quotes/yahoo-session.ts`, com o cookie e o crumb em memória.
- Modify: `src/lib/quotes/refresh.ts`: adicionar `refreshFundamentals(userId)`, chamada no fim de `refreshQuotes` com `.catch(() => undefined)`.

**Interfaces:**
- **Consumes:** `sanitizeRatio`, `dyFromDividends`, `appliesTo` (Task 2); `getJson`, `mapLimit` (`src/lib/quotes/http.ts`); `yahooSymbol` (`providers.ts`).
- **Produces:**
  - `yahooSession(force?: boolean): Promise<{ cookie: string; crumb: string } | null>`:
    - faz GET em `https://fc.yahoo.com/` e captura o `set-cookie`;
    - depois GET em `https://query2.finance.yahoo.com/v1/test/getcrumb` com esse cookie;
    - guarda o resultado em memória por 6 h; `force` renova.
  - `yahooFundamentals(symbol: string): Promise<{ pe: number | null; pb: number | null } | null>`:
    - usa `v10/finance/quoteSummary/{symbol}?modules=summaryDetail,defaultKeyStatistics&crumb=…`;
    - lê `summaryDetail.trailingPE.raw` e `defaultKeyStatistics.priceToBook.raw`;
    - com 401, renova a sessão uma vez e tenta de novo.
  - `yahooDividends(symbol: string): Promise<{ date: Date; amount: number }[] | null>`: usa `v8/finance/chart/{symbol}?range=1y&interval=1mo&events=div` e lê `chart.result[0].events.dividends`.
  - `refreshFundamentals(userId: string): Promise<void>`:
    - **Quais ativos:** os de cotação YAHOO ou BRAPI cuja classe tenha ao menos um indicador (`INDICATORS_BY_CLASS[c].length > 0`), com `autoFetchedAt` ausente ou com mais de 24 h.
    - **Concorrência:** 4.
    - **Cálculo:**
      - DY por `dyFromDividends` com o preço de `PriceQuote`;
      - P/L e P/VP por `yahooFundamentals`;
      - indicadores que não se aplicam à classe ficam `null`.
    - **Gravação:** upsert em `AssetFundamentals` só dos campos `*Auto` e de `autoFetchedAt`. Os campos manuais nunca são tocados.

- [ ] **Step 1:** implementar as funções acima.
- [ ] **Step 2:** rodar `npx tsc --noEmit; npx eslint src tests; npx vitest run`. Esperado: tudo passa.
- [ ] **Step 3:** verificar com um script `tsx` no scratchpad, com `--conditions=react-server`:
  - chamar `refreshFundamentals` para o usuário demo;
  - imprimir `AssetFundamentals`: uma ação deve ter `peAuto`, `pbAuto` e `dyAuto` preenchidos, e um FII deve ter `peAuto = null`;
  - rodar de novo logo em seguida: nenhuma requisição (TTL), com `autoFetchedAt` inalterado.

### Task 6: Formulário do ativo — CNPJ e indicadores manuais

**Files:**
- Modify: `src/server/actions/assets.ts`:
  - `assetSchema` ganha `cnpj`, `peManual`, `pbManual` e `dyManual` (strings opcionais em formato BR, lidas com `parseDecimalInput`);
  - `upsertAssetForUser` grava `Asset.cnpj` (só se a classe estiver em `CNPJ_CLASSES`) e faz upsert dos campos manuais de `AssetFundamentals`;
  - `manualUpdatedAt = now` quando algum campo manual mudar.
- Modify: `src/components/assets/asset-dialogs.tsx`:
  - `AssetEditable` ganha `cnpj: string | null` e `indicators: { pe, pb, dy: { auto: number | null; manual: number | null } }`;
  - `AssetForm` mostra o campo CNPJ (classes de `CNPJ_CLASSES`) e os campos aplicáveis, com o valor automático como *placeholder* ("auto: 8,19");
  - botão "Limpar valores manuais".
- Modify: `src/app/(app)/ativos/page.tsx`: incluir `fundamentals` no `findMany` e montar o novo `AssetEditable`.

**Interfaces:**
- **Consumes:** `cnpjField`, `formatCnpj` (Task 1); `appliesTo`, `CNPJ_CLASSES` (Task 2); o modelo `AssetFundamentals` (Task 3).
- **Produces:** `AssetEditable.cnpj` e `AssetEditable.indicators` (formato acima), usados na Task 7.

- [ ] **Step 1:** implementar. Um campo manual vazio grava `null` (volta ao automático), e "0" grava 0.
- [ ] **Step 2:** rodar `npx tsc --noEmit; npx eslint src tests; npx vitest run`. Esperado: tudo passa.
- [ ] **Step 3:** no demo, editar uma ação:
  - informar P/VP manual 1,5 → salva;
  - reabrir: o campo mostra 1,5;
  - apagar o campo e salvar → `pbManual` volta a ser `null` no banco.

### Task 7: Tela de Ativos — colunas ordenáveis e cards

**Files:**
- Modify: `src/app/(app)/ativos/page.tsx`:
  - ler `searchParams.ordem` (`ticker`, `pe`, `pb` ou `dy`; padrão `ticker`) e `searchParams.dir` (`asc` ou `desc`; padrão `asc` para ticker e `desc` para os indicadores);
  - ordenar dentro de cada grupo de classe com `compareIndicator`, sobre o valor de `effectiveIndicator`.
- Create: `src/components/assets/indicator-value.tsx`: `IndicatorValue({ ind, kind })`. Mostra o valor (DY com `percent()`, P/L e P/VP com 2 casas) e um selo discreto "manual" quando for manual. O `title` traz "auto · dd/mm" ou "manual · dd/mm". Sem valor, mostra "—".
- Modify: visualização **Lista** — colunas P/L, P/VP e DY, com cabeçalho em `Link` que alterna a direção (`aria-sort`). Os indicadores que não se aplicam à classe aparecem como "—".
- Modify: visualização **Cards** — uma linha com os indicadores aplicáveis (rótulo e valor).

**Interfaces:**
- **Consumes:** `effectiveIndicator`, `compareIndicator`, `appliesTo` (Task 2); `AssetEditable.indicators` (Task 6).

- [ ] **Step 1:** implementar.
- [ ] **Step 2:** rodar `npx tsc --noEmit; npx eslint src tests; npx vitest run`. Esperado: tudo passa.
- [ ] **Step 3:** com o demo logado via curl, fazer GET em `/ativos?ordem=dy&dir=desc`. Esperado: 200 e, num grupo, os DY em ordem decrescente com "—" no fim. Conferir também a visualização em cards (cookie `mw_assets_view=cards`).

### Task 8: Fechamento

**Files:**
- Modify: `README.md`: novos bullets "Juntar contas de corretora", "CNPJ e observação da corretora" e "Indicadores P/L, P/VP e DY (automáticos com correção manual)".

- [ ] **Step 1:** parar o dev server e rodar `npm run build`. Esperado: build concluído (só os avisos conhecidos do `jose`). Religar o dev server.
- [ ] **Step 2:** rodar `npx vitest run`. Esperado: todos passam (45 anteriores + os novos).
- [ ] **Step 3:** informar ao usuário os passos manuais do caso real, conforme o spec:
  1. juntar Toro → Santander Corretora, excluindo as 2 cópias manuais de GARE11;
  2. renomear para "Santander (ex-Toro)";
  3. desfazer o lote de negociações de 07/12 e reimportar o arquivo.
