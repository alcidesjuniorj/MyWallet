# MyWallet

Sistema web para controle de carteiras de investimento: ações, FIIs, ETFs, BDRs, stocks, REITs, cripto e renda fixa, com operações em múltiplas corretoras.

## Funcionalidades

- **Carteiras personalizadas**: nome, cor, descrição e meta de alocação por classe, com sugestão de rebalanceamento.
- **Operações**: compra, venda, proventos (dividendos, JCP, rendimentos de FII, juros), aluguel de ações (BTC), depósitos e saques, desdobramento, grupamento e bonificação.
- **Multicorretora**: cada operação é vinculada a uma conta do titular; a posição aparece consolidada e por corretora. A venda é validada contra a quantidade disponível na corretora escolhida.
- **Preço médio ponderado** (padrão Receita Federal): taxas entram no custo, vendas não alteram o PM, e o PM reinicia quando a posição zera. Lucro realizado é apurado.
- **Saldo para investir** por corretora e moeda (R$ e US$).
- **Importação da B3** (Operações → Importar da B3): lê o relatório "Negociação" da Área do Investidor (.xlsx), une códigos fracionários ao lote (KLBN4F → KLBN4), reconhece variações do nome da corretora, cadastra só os ativos que faltam e nunca importa a mesma linha duas vezes. Antes de gravar, mostra o que é novo, já importado, possível duplicata ou erro (venda acima da posição). Cria aportes só onde o saldo ficaria negativo, e cada importação pode ser desfeita.
- **Proventos da B3**: na mesma tela, o relatório "Proventos Recebidos" (vários arquivos de uma vez) vira Dividendos, JCP e Rendimentos de FII pelo valor líquido. "Reembolso" (provento repassado no aluguel) vira Reembolso de provento, e "Amortização"/"Restituição de Capital" vira Devolução de capital (exceto renda fixa). O tipo de relatório é detectado sozinho. Leilão de frações e afins são mostrados, mas não importados, e a quantidade da B3 é conferida com a posição da carteira.
- **Devolução de capital**: entra no saldo e reduz o custo da posição (o preço médio cai, a quantidade não muda); o que passar do custo vira lucro realizado. Não conta como provento.
- **Reembolso de provento**: o provento repassado pelo tomador de ações emprestadas (aluguel) aparece separado dos dividendos nos gráficos e na aba Proventos.
- **Juntar contas de corretora** (Corretoras): une duas contas (ex.: corretora comprada por outra), move lançamentos e nomes usados na importação e aponta possíveis duplicatas antes de confirmar.
- **CNPJ e observação da corretora**: CNPJ validado e anotações gerais em cada conta.
- **Indicadores P/L, P/VP e DY** (Ativos): preenchidos automaticamente uma vez por dia (DY calculado pelos proventos de 12 meses; P/L e P/VP do Yahoo), com correção manual que prevalece. Colunas ordenáveis na lista e resumo nos cards. CNPJ do emissor/fundo nos ativos brasileiros.
- **Cotações automáticas**: Yahoo Finance (B3, EUA e cripto), brapi.dev (opcional), CoinGecko, AwesomeAPI (câmbio) e Banco Central/SGS (CDI, SELIC, IPCA). Cache de 15 minutos; falha de um provedor nunca derruba a tela.
- **Renda fixa marcada na curva**: prefixado, % do CDI/SELIC e IPCA+.
- **Dashboard**: patrimônio, rentabilidade, proventos de 12 meses, evolução patrimonial (reconstruída com histórico mensal), alocação por classe e por corretora, destaques do dia.
- **Layout responsivo**: sidebar no desktop; no celular, barra inferior com botão flutuante "+", tabelas viram cards e modais viram bottom-sheet. Tema claro/escuro.

## Stack

Next.js 15 (App Router, Server Actions) · TypeScript · Prisma 6 + PostgreSQL · Auth.js v5 · Tailwind CSS v4 · Recharts · decimal.js · Vitest

## Como rodar

```bash
npm install
cp .env.example .env            # ajuste DATABASE_URL e AUTH_SECRET

# Banco (opção A, Docker)
docker compose up -d
# Banco (opção B, sem Docker): ver comentários no .env.example
npx prisma dev -n mywallet -d -P 51214

npx prisma migrate deploy       # cria as tabelas
npx prisma db seed              # corretoras + usuário demo
npm run dev                     # http://localhost:3000
```

**Usuário demo:** `demo@mywallet.dev` / `demo1234`. Ele vem com 4 corretoras, 2 carteiras, 14 ativos e cerca de 90 operações. Rodar o seed de novo recria esse usuário do zero.

## Scripts

| Comando | O que faz |
|---|---|
| `npm run dev` | servidor de desenvolvimento |
| `npm run build` / `npm start` | build e servidor de produção |
| `npm test` | testes do motor de cálculo (Vitest) |
| `npm run lint` | ESLint |
| `npm run db:seed` | popula corretoras e usuário demo |

## Estrutura

```
prisma/                  schema, migrações e seed
src/lib/finance/         motor de cálculo puro (posição, PM, saldo, proventos, renda fixa, valorização)
src/lib/quotes/          provedores de cotação, câmbio, índices e histórico
src/server/actions/      server actions (auth, carteiras, corretoras, ativos, operações, cotações)
src/server/queries/      montagem da visão da carteira e listagens
src/components/          UI, gráficos, layout e componentes de domínio
src/app/(auth)           login e cadastro
src/app/(app)            dashboard, carteiras, operações, ativos, corretoras, configurações
tests/unit/              testes do motor de cálculo
```

## Observações

- Valores monetários usam `Decimal` no banco e `decimal.js` no cálculo; nunca ponto flutuante.
- Feriados não entram na contagem de dias úteis da renda fixa, então a marcação na curva é uma aproximação.
- Apuração de IR e importação de notas de corretagem estão previstas para a fase 2.
