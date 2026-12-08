# Unificação Toro→Santander, cadastro de corretora e indicadores de ativos

## Intenção

1. **Toro e Santander são a mesma conta.** O Santander comprou a Toro. No relatório da B3, as operações aparecem como "TORO" até 2025 e como "SANTANDER" a partir de 2026. Por isso a importação criou duas contas.
   - **Situação no banco (usuário principal):**
     - "Toro - Conta PF": 358 lançamentos, de 12/2020 a 06/2026, alias `TORO`.
     - "Santander Corretora": 23 lançamentos, de 01/2026 a 11/2026, alias `SANTANDER`.
     - Os 5 ativos que aparecem nas duas contas têm a posição dividida entre elas: GARE11, BRCR11, DEVA11, KLBN4 e TEPP11.
   - **Problemas causados:**
     - a validação de vendas é feita por conta, então uma venda futura pelo Santander de cotas compradas na Toro é recusada;
     - o saldo em corretora fica dividido entre as duas contas.
   - **Resultado desejado:** uma conta só, chamada **"Santander (ex-Toro)"**.
2. **Corretora:** acrescentar os campos CNPJ e Observação (anotações gerais).
3. **Ativo:** acrescentar CNPJ e os indicadores P/L, P/VP e DY.
   - **Uso:** consultar na tela de Ativos e **comparar ativos antes de aportar**.

## Metas e não-metas

- **Meta:** o histórico desde 2020 numa conta só. As próximas importações com "TORO" ou "SANTANDER" devem cair nessa conta.
- **Meta:** indicadores atualizados sem digitação, sempre que houver fonte, com correção manual quando faltar ou estiver errado.
- **Não-meta:** histórico de indicadores, alertas e telas de análise fundamentalista.
- **Não-meta:** editar o catálogo global de corretoras, que é compartilhado entre usuários.
- **Anti-meta:**
  - perder ou duplicar lançamentos na unificação;
  - mostrar um indicador sem dizer de onde veio e de quando é;
  - quebrar a atualização de cotações quando o Yahoo falhar.

## Abordagens

### Unificação

1. **Recurso "Juntar contas" na tela de Corretoras (escolhida).** Move os lançamentos e os aliases de uma conta para outra e apaga a conta de origem. Pode ser reaproveitado em outras compras de corretora.
2. **Script avulso no banco.** É mais rápido, mas não pode ser reaproveitado e precisaria identificar o usuário dentro do script.
3. **Só redirecionar o alias para as próximas importações.** Não corrige o histórico.

### Indicadores

O usuário escolheu a opção **C: automático com correção manual**. As alternativas descartadas:
- **A, tudo automático:** deixa buracos, por exemplo o P/VP de FII que o Yahoo não traz, e não há como corrigir valores duvidosos.
- **B, tudo manual:** dá trabalho e os valores envelhecem.

## Design

### 1. Juntar contas (Corretoras)

- **Onde fica:** nova ação "Juntar com outra conta…" no menu de cada conta.
  - Um diálogo pede a **conta de destino** e mostra quantos lançamentos e aliases serão movidos.
  - A ação é confirmada com aviso de que não pode ser desfeita.
- **Duplicatas suspeitas (decisão do usuário):** antes de confirmar, o diálogo lista os pares origem/destino com o mesmo ativo, tipo, data, quantidade e preço unitário (compras e vendas; proventos com mesmo ativo, tipo, data e valor).
  - Cada par tem uma caixa marcada para **apagar a cópia lançada à mão** (sem `importBatchId`) e manter a importada.
  - Se as duas cópias forem manuais ou as duas importadas, a caixa vem desmarcada e apaga a da origem.
  - Caso real: 2 compras de GARE11 em 27/03/2026 (100 × 8,47) e 03/06/2026 (200 × 8,24), lançadas à mão na Toro e importadas no Santander.
- **Server action `previewMergeAction(sourceId, targetId)`:** devolve as contagens e as duplicatas suspeitas.
- **Server action `mergeBrokerAccountsAction(sourceId, targetId, deleteIds[])`.** As duas contas precisam pertencer ao usuário e ser diferentes, e os `deleteIds` precisam estar entre as duplicatas calculadas no servidor. Numa única transação do banco:
  1. Apaga os lançamentos de `deleteIds`.
  2. `transaction.updateMany({ where: { brokerAccountId: source }, data: { brokerAccountId: target } })`.
  3. Aliases da origem passam para o destino com `brokerAlias.updateMany`. Não há conflito possível, porque `@@unique([userId, alias])` garante que cada alias já pertence a uma única conta.
  4. Observação: se as duas contas tiverem texto, o da origem é anexado ao do destino. CNPJ e número da conta da origem só preenchem o destino quando ele estiver vazio.
  5. `brokerAccount.delete` da origem.
- **Efeitos:**
  - lotes de importação, o desfazer de lotes e as chaves de importação continuam funcionando, porque não guardam a conta;
  - os aportes automáticos das duas contas se somam;
  - `revalidatePath` nas telas que mostram contas, saldos e posições.
- **Aplicação ao caso real (feita pelo usuário, pela tela):**
  1. Juntar **Toro → Santander Corretora**, apagando as 2 duplicatas manuais de GARE11.
  2. Editar o apelido para "Santander (ex-Toro)".
  3. **Refazer a importação de negociações (decisão do usuário):** desfazer o lote de 07/12 e importar o mesmo arquivo de novo. Com uma conta só e os proventos já lançados, os aportes automáticos são recalculados de forma mais realista. Não precisa de código novo.

### 2. Corretora: CNPJ e Observação

- **Migration:** `BrokerAccount.cnpj String?` (só dígitos, 14) e `BrokerAccount.notes String?` (até 2000 caracteres). Os campos ficam na **conta do usuário**, não no catálogo `Broker`, que é compartilhado.
- **Formulários de vincular e editar:**
  - campo CNPJ com máscara `00.000.000/0000-00` e validação dos dígitos verificadores;
  - Observação num `textarea`.
- **Card da conta:** mostra o CNPJ formatado e as primeiras linhas da observação.
- **Catálogo (decisão do implementador):** ao vincular uma conta, se o `Broker` do catálogo tiver `cnpj`, o campo vem preenchido. Hoje nenhum registro do catálogo tem CNPJ.

### 3. Ativo: CNPJ e indicadores

- **Migration:**
  - `Asset.cnpj String?`;
  - novo modelo 1:1 `AssetFundamentals { assetId @id, peAuto, pbAuto, dyAuto Decimal?, autoFetchedAt DateTime?, peManual, pbManual, dyManual Decimal?, manualUpdatedAt DateTime? }`. O cascade acompanha o ativo.
- **Indicadores aplicáveis por classe** (fora da tabela, o campo fica oculto):

  | Classe | P/L | P/VP | DY |
  |---|---|---|---|
  | STOCK_BR, BDR, STOCK_US | ✓ | ✓ | ✓ |
  | FII, REIT | — | ✓ | ✓ |
  | ETF_BR, ETF_US | — | — | ✓ |
  | CRYPTO, FIXED_INCOME | — | — | — |

  O CNPJ aparece para as classes brasileiras: STOCK_BR, FII, ETF_BR e BDR.
- **Busca automática:**
  - **Quando:** dentro de `refreshQuotes`, com TTL de **24 h** por ativo (`autoFetchedAt`), só para as classes da tabela, com concorrência limitada. As falhas são silenciosas e mantêm o último valor.
  - **DY:** soma dos dividendos dos últimos 12 meses (`v8/chart?range=1y&events=div`, endpoint já usado) dividida pelo preço atual.
  - **P/L e P/VP:**
    - origem: `v10/finance/quoteSummary` (módulos `summaryDetail` e `defaultKeyStatistics`, campos `trailingPE` e `priceToBook`);
    - exige o cookie de `fc.yahoo.com` e um crumb de `v1/test/getcrumb`, guardados em memória do processo e renovados quando houver erro 401;
    - valores ausentes, negativos ou não finitos são gravados como `null`.
- **Valor exibido:** o manual, se houver; senão o automático. A origem e a data aparecem como selo ou tooltip: "manual · 02/12" ou "auto · 08/12".
- **Formulário do ativo:**
  - campo CNPJ (classes BR);
  - campos manuais de P/L, P/VP e DY (%) com o valor automático como *placeholder*;
  - campo vazio significa "usar automático";
  - um botão limpa os valores manuais.
- **Tela de Ativos:**
  - **Lista:** colunas P/L, P/VP e DY, ordenáveis por clique no cabeçalho. O estado fica na URL (`?ordem=dy&dir=desc`) e vale dentro de cada grupo de classe; valores vazios vão para o fim.
  - **Cards:** uma linha com os três indicadores.
  - **Privacidade:** os indicadores não são mascarados, porque são dados de mercado, como a cotação.

## Restrições

- Next 15, Prisma 6 e Postgres. A migration segue o fluxo `migrate diff` + `deploy`, com o arquivo gravado sem BOM.
- Testes só no usuário demo. **Não alterar os dados do usuário principal**: a junção Toro→Santander é feita por ele, pela tela.
- O Yahoo é uma fonte não oficial. Nada pode quebrar se ele parar de responder.

## Decisões deixadas ao implementador

- Layout exato dos diálogos e das colunas, seguindo os componentes existentes (`Field`, `Input`, `Card`, `Badge`).
- Formato dos números: P/L e P/VP com 2 casas, DY em % com 2 casas (`percent`).
- Testes unitários para: validação de CNPJ, cálculo do DY, escolha manual/automático e regra de aplicabilidade por classe.
