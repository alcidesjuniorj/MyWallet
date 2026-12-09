# Devolução de capital e Reembolso de provento — design

## Intenção

O usuário recebe valores que hoje o sistema não sabe tratar e que a importação da B3 descarta como "não suportado":

- **Devolução de capital** (redução de capital de companhia, "Restituição de Capital" na B3, e "Amortização" de FII): a empresa/fundo devolve parte do capital investido. Regras que o usuário definiu:
  - registrar o valor recebido como reembolso de capital;
  - registrar a entrada financeira;
  - não classificar como dividendo nem rendimento da carteira;
  - reduzir o custo fiscal total da posição pelo valor recebido;
  - manter a quantidade de ações (salvo evento societário que diga o contrário, lançado à parte).
- **Reembolso de provento (aluguel/BTC)**: nos arquivos do usuário, as linhas "Reembolso" da B3 (KLBN4, CXSE3, TASA4, sem quantidade, no mesmo dia de um dividendo) são o provento repassado pelo tomador das ações que o usuário emprestou. O usuário confirmou que emprestou essas ações. São renda, não devolução de capital. O usuário escolheu um **tipo próprio** ("opção B") para que esses valores apareçam separados dos dividendos (gráficos e IR).

## Objetivos

1. Novo tipo `CAPITAL_RETURN` ("Devolução de capital"): entra no saldo, reduz o custo total da posição, não muda a quantidade, fica no grupo **Eventos**, fora de proventos.
2. Novo tipo `INCOME_REFUND` ("Reembolso de provento"): renda, grupo **Proventos**, série própria no gráfico de proventos.
3. Lançamento manual dos dois em Nova Operação.
4. Importação de Proventos da B3 passa a trazer "Reembolso" → `INCOME_REFUND` e "Amortização" / "Restituição de Capital" → `CAPITAL_RETURN`.

## Não objetivos

- Apuração de IR (fase 2 do projeto); só deixamos os tipos separados.
- Descobrir se o reembolso era de dividendo ou de JCP (a B3 não informa).
- Outros eventos ainda não suportados (Leilão de Fração, Juros de renda fixa etc.) continuam "não suportado".
- Redução de capital com cancelamento de ações: o usuário lança a devolução e, à parte, um grupamento/ajuste.

## Anti-objetivos

- O custo da posição nunca pode ficar negativo.
- Devolução de capital não pode aparecer em "proventos 12 meses", no gráfico de proventos nem na aba Proventos da carteira.
- Lançamentos já importados não podem ser duplicados ou alterados ao reimportar.

## Abordagens consideradas

- **Escolhida — tipos novos no enum `TransactionType`**: cada cálculo (posição, saldo, proventos) trata o tipo explicitamente. Exige migração do enum, mas encaixa no motor existente sem gambiarras.
- Descartada — registrar devolução como "venda de 0 ações": distorce o lucro realizado e confunde o histórico.
- Descartada — ajustar o preço médio à mão: não existe campo persistido; a posição é recalculada a cada leitura e o ajuste se perderia.
- Reembolso: **opção B (tipo próprio)** escolhida pelo usuário; a opção A (gravar como Dividendo com observação) foi descartada porque os valores se misturam aos dividendos e precisam ser separados na declaração.

## Comportamento

### `CAPITAL_RETURN`
- Campos: ativo, conta, data, `amount` (valor líquido recebido, > 0), `taxes` = 0, `quantity` = 0.
- **Saldo** (`cashEffect`): `+amount`.
- **Posição** (`computePosition`): `cost -= amount` (e `costBase -= amount × fx`). Quantidade inalterada; o preço médio cai por consequência.
  - Se `amount` > custo atual: custo vai a zero e o excedente vira **lucro realizado** (`realizedPnL`). Também com posição zerada (custo 0): tudo é lucro realizado e uma advertência é registrada em `warnings`.
- **Proventos**: não entra em `INCOME_TYPES`, `incomeByMonth`, `incomeTotal`, `INCOME_SERIES` nem na aba Proventos.
- **Grupo**: `corporate` (filtro "Eventos" de Operações).
- **Rentabilidade**: nenhuma mudança na fórmula — o valor sai do custo e entra no caixa; o preço de mercado cai na data ex.

### `INCOME_REFUND`
- Tratado igual aos demais proventos: entra em `INCOME_TYPES` (saldo = `amount − taxes`, soma em `income` da posição, gráficos e totais).
- Grupo `income`; série própria em `INCOME_SERIES` (próximo slot de cor, `--series-6`); aparece na aba Proventos da carteira.

### Nova Operação (manual)
- "Reembolso de provento" entra na lista de tipos da aba **Provento**, com os mesmos campos (valor, IR).
- "Devolução de capital" entra na lista da aba **Evento**; para ela o formulário pede **Valor recebido** em vez de quantidade/proporção. Dica: "Reduz o custo da posição; não é provento".

### Importação de Proventos da B3
- `incomeKindOf`: "Reembolso" → `REFUND`; "Amortização" e "Restituição de Capital" → `CAPITAL_RETURN`; demais continuam `UNSUPPORTED`.
- Mapeamento para o tipo do sistema: `REFUND` → `INCOME_REFUND`, `CAPITAL_RETURN` → `CAPITAL_RETURN`.
- `importKey` não muda de fórmula. Linhas que antes eram "não suportado" nunca foram gravadas, então reimportar os mesmos arquivos agora as traz como "Nova" sem duplicar nada.
- Aviso de quantidade: não se aplica a Reembolso (a B3 manda "-"); para Amortização/Restituição continua comparando com a posição.
- Resumo da revisão ganha os totais "Reembolsos" e "Devolução de capital".
- **(Decisão do Claude)** "Amortização" de ativo **FIXED_INCOME** continua "não suportado": o preço da renda fixa (`fixedIncomePrice`) é calculado a partir do principal comprado e ignora amortizações, então reduzir o custo contaria o valor duas vezes. Nos arquivos do usuário só há amortizações de FII.
- Conferido nos dados do usuário: nenhuma das 10 linhas (8 Reembolsos, 2 Amortizações) foi lançada à mão, então a checagem de duplicata por tipo é suficiente; não é preciso casar tipos diferentes.

### Formulário manual (servidor)
- `saveTransactionAction` hoje grava `amount` só para os grupos de proventos e caixa; `CAPITAL_RETURN` (grupo `corporate`) precisa de ramo próprio que exija `amount` > 0 e não exija quantidade/proporção.

### Rentabilidade e "investido" (decisão do Claude)
- O custo reduzido é o custo fiscal, como o usuário pediu; "investido", o % de rentabilidade do ativo e a linha de histórico usam esse custo. Depois de uma devolução grande, o % do ativo sobe porque a base diminui. Aceito: segue a regra fiscal pedida e os valores envolvidos hoje são pequenos (R$ 7,30 e R$ 38,30). Um "capital investido original" separado fica fora desta entrega.

### Juntar contas
- `broker-merge.ts`: os dois tipos novos usam a chave de duplicata por valor (asset, tipo, data, amount), como os proventos.

## Restrições

- Migração do enum via `prisma migrate diff` + `migrate deploy` (arquivo sem BOM); parar o dev server antes do `generate`.
- Testes do motor (Vitest) para posição, saldo e proventos; testes do parser B3 para o mapeamento de eventos.
- Testes manuais só no usuário demo; os dados do usuário principal não são alterados pelo desenvolvimento — ele reimporta pela tela.

## Deixado para quem implementa

- Nomes internos das variantes de `B3IncomeKind` e o texto exato das dicas.
- Ícone/cor dos novos tipos na lista de Operações (seguir o padrão do grupo).
