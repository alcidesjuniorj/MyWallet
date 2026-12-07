import { PrismaClient, type AssetClass, type QuoteSource, type RateIndex, type TransactionType } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

const BROKERS: Array<[string, string]> = [
  ["XP Investimentos", "BR"],
  ["BTG Pactual", "BR"],
  ["Rico", "BR"],
  ["Clear", "BR"],
  ["Inter Invest", "BR"],
  ["NuInvest", "BR"],
  ["Itaú Corretora", "BR"],
  ["BB Investimentos", "BR"],
  ["Bradesco Corretora", "BR"],
  ["Genial Investimentos", "BR"],
  ["Toro Investimentos", "BR"],
  ["Santander Corretora", "BR"],
  ["Ágora Investimentos", "BR"],
  ["C6 Bank", "BR"],
  ["Avenue", "US"],
  ["Nomad", "US"],
  ["Interactive Brokers", "US"],
  ["Charles Schwab", "US"],
  ["Binance", "INTL"],
  ["Mercado Bitcoin", "BR"],
  ["Coinbase", "US"],
];

async function seedBrokers() {
  for (const [name, country] of BROKERS) {
    const existing = await prisma.broker.findFirst({ where: { name, userId: null } });
    if (!existing) await prisma.broker.create({ data: { name, country } });
  }
}

/** Data UTC a N meses de hoje, no dia indicado. */
function d(monthsAgo: number, day: number) {
  const now = new Date();
  const dt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsAgo, day));
  return dt > now ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), Math.max(1, now.getUTCDate() - 1))) : dt;
}

async function seedDemo() {
  const email = "demo@mywallet.dev";
  const old = await prisma.user.findUnique({ where: { email } });
  if (old) {
    // recria do zero: operações (via carteiras) antes de contas/ativos, que são protegidos por FK
    await prisma.portfolio.deleteMany({ where: { userId: old.id } });
    await prisma.user.delete({ where: { id: old.id } });
  }

  const user = await prisma.user.create({
    data: { name: "Investidor Demo", email, passwordHash: await bcrypt.hash("demo1234", 10) },
  });
  const broker = async (name: string) => (await prisma.broker.findFirstOrThrow({ where: { name, userId: null } })).id;

  const xp = await prisma.brokerAccount.create({ data: { userId: user.id, brokerId: await broker("XP Investimentos"), accountNumber: "123456" } });
  const btg = await prisma.brokerAccount.create({ data: { userId: user.id, brokerId: await broker("BTG Pactual") } });
  const avenue = await prisma.brokerAccount.create({ data: { userId: user.id, brokerId: await broker("Avenue") } });
  const binance = await prisma.brokerAccount.create({ data: { userId: user.id, brokerId: await broker("Binance") } });

  const main = await prisma.portfolio.create({
    data: {
      userId: user.id,
      name: "Carteira Principal",
      description: "Longo prazo: ações, FIIs, renda fixa e exterior",
      color: "#3b82f6",
      targetAllocation: { STOCK_BR: 30, FII: 25, FIXED_INCOME: 25, STOCK_US: 10, REIT: 5, ETF_BR: 5 },
    },
  });
  const crypto = await prisma.portfolio.create({
    data: { userId: user.id, name: "Cripto", description: "Exposição a criptoativos", color: "#f59e0b" },
  });

  type A = { ticker: string; name: string; cls: AssetClass; cur?: "BRL" | "USD"; src?: QuoteSource; ext?: string; idx?: RateIndex; rate?: number; mat?: Date; issuer?: string };
  const defs: A[] = [
    { ticker: "PETR4", name: "Petrobras PN", cls: "STOCK_BR" },
    { ticker: "ITUB4", name: "Itaú Unibanco PN", cls: "STOCK_BR" },
    { ticker: "WEGE3", name: "WEG ON", cls: "STOCK_BR" },
    { ticker: "HGLG11", name: "CSHG Logística FII", cls: "FII" },
    { ticker: "MXRF11", name: "Maxi Renda FII", cls: "FII" },
    { ticker: "KNRI11", name: "Kinea Renda Imobiliária FII", cls: "FII" },
    { ticker: "BOVA11", name: "iShares Ibovespa ETF", cls: "ETF_BR" },
    { ticker: "AAPL", name: "Apple Inc.", cls: "STOCK_US", cur: "USD" },
    { ticker: "MSFT", name: "Microsoft Corporation", cls: "STOCK_US", cur: "USD" },
    { ticker: "O", name: "Realty Income Corporation", cls: "REIT", cur: "USD" },
    { ticker: "BTC", name: "Bitcoin", cls: "CRYPTO", src: "YAHOO", ext: "BTC-USD" },
    { ticker: "ETH", name: "Ethereum", cls: "CRYPTO", src: "YAHOO", ext: "ETH-USD" },
    { ticker: "CDB-BANCOX-2028", name: "CDB Banco X 110% CDI", cls: "FIXED_INCOME", src: "FIXED_INCOME", idx: "CDI", rate: 110, mat: new Date(Date.UTC(2028, 5, 15)), issuer: "Banco X" },
    { ticker: "IPCA-2035", name: "Tesouro IPCA+ 2035", cls: "FIXED_INCOME", src: "FIXED_INCOME", idx: "IPCA", rate: 6.4, mat: new Date(Date.UTC(2035, 4, 15)), issuer: "Tesouro Nacional" },
  ];
  const assets: Record<string, { id: string; cur: "BRL" | "USD" }> = {};
  for (const a of defs) {
    const created = await prisma.asset.create({
      data: {
        userId: user.id,
        ticker: a.ticker,
        name: a.name,
        assetClass: a.cls,
        currency: a.cur ?? "BRL",
        quoteSource: a.src ?? "YAHOO",
        externalId: a.ext ?? null,
        rateIndex: a.idx ?? null,
        rate: a.rate ?? null,
        maturity: a.mat ?? null,
        issuer: a.issuer ?? null,
      },
    });
    assets[a.ticker] = { id: created.id, cur: a.cur ?? "BRL" };
  }

  type T = {
    p?: string;
    b: string;
    t: TransactionType;
    date: Date;
    a?: string;
    q?: number;
    px?: number;
    amt?: number;
    fees?: number;
    tax?: number;
    ratio?: number;
    cur?: "BRL" | "USD";
    fx?: number;
  };
  const txs: T[] = [
    // Saldo
    { b: xp.id, t: "DEPOSIT", date: d(14, 3), amt: 40000 },
    { b: btg.id, t: "DEPOSIT", date: d(14, 5), amt: 25000 },
    { b: xp.id, t: "DEPOSIT", date: d(8, 2), amt: 15000 },
    { b: btg.id, t: "DEPOSIT", date: d(4, 2), amt: 10000 },
    { b: btg.id, t: "DEPOSIT", date: d(12, 1), amt: 15000 },
    { b: avenue.id, t: "DEPOSIT", date: d(12, 10), amt: 4000, cur: "USD", fx: 5.45 },
    { b: avenue.id, t: "DEPOSIT", date: d(5, 10), amt: 2000, cur: "USD", fx: 5.6 },
    // Ações (PETR4 comprada em duas corretoras)
    { b: xp.id, t: "BUY", date: d(14, 8), a: "PETR4", q: 300, px: 36.4, fees: 4.9 },
    { b: btg.id, t: "BUY", date: d(10, 12), a: "PETR4", q: 200, px: 39.1, fees: 0 },
    { b: xp.id, t: "SELL", date: d(3, 14), a: "PETR4", q: 100, px: 42.8, fees: 4.9 },
    { b: xp.id, t: "BUY", date: d(13, 4), a: "ITUB4", q: 400, px: 31.2, fees: 4.9 },
    { b: btg.id, t: "BUY", date: d(9, 6), a: "WEGE3", q: 150, px: 52.3, fees: 0 },
    { b: btg.id, t: "BUY", date: d(2, 9), a: "WEGE3", q: 50, px: 47.9, fees: 0 },
    { b: xp.id, t: "BUY", date: d(11, 15), a: "BOVA11", q: 30, px: 122.5, fees: 4.9 },
    // FIIs
    { b: xp.id, t: "BUY", date: d(14, 10), a: "HGLG11", q: 60, px: 158.3, fees: 0 },
    { b: btg.id, t: "BUY", date: d(12, 3), a: "MXRF11", q: 1200, px: 10.05, fees: 0 },
    { b: btg.id, t: "BUY", date: d(6, 3), a: "MXRF11", q: 500, px: 9.62, fees: 0 },
    { b: xp.id, t: "BUY", date: d(7, 20), a: "KNRI11", q: 40, px: 141.8, fees: 0 },
    // Renda fixa
    { b: xp.id, t: "BUY", date: d(13, 20), a: "CDB-BANCOX-2028", q: 1, px: 12000 },
    { b: btg.id, t: "BUY", date: d(9, 18), a: "IPCA-2035", q: 1, px: 8000 },
    // Exterior (USD)
    { b: avenue.id, t: "BUY", date: d(12, 14), a: "AAPL", q: 8, px: 228.5, fees: 0, fx: 5.45 },
    { b: avenue.id, t: "BUY", date: d(11, 4), a: "MSFT", q: 4, px: 415.2, fees: 0, fx: 5.5 },
    { b: avenue.id, t: "BUY", date: d(5, 12), a: "O", q: 20, px: 56.4, fees: 0, fx: 5.6 },
    // Eventos corporativos
    { b: xp.id, t: "BONUS", date: d(5, 22), a: "ITUB4", q: 40, px: 18.45 },
    // Aluguel (BTC)
    { b: xp.id, t: "LEND_FEE", date: d(6, 28), a: "PETR4", amt: 38.7, tax: 0 },
    { b: xp.id, t: "LEND_FEE", date: d(2, 28), a: "ITUB4", amt: 52.1, tax: 0 },
    // Cripto
    { p: "crypto", b: binance.id, t: "DEPOSIT", date: d(11, 2), amt: 13000 },
    { p: "crypto", b: binance.id, t: "BUY", date: d(11, 5), a: "BTC", q: 0.012, px: 520000, fees: 12 },
    { p: "crypto", b: binance.id, t: "BUY", date: d(4, 9), a: "ETH", q: 0.35, px: 17800, fees: 6 },
  ];

  // Proventos recorrentes
  for (let m = 13; m >= 0; m--) {
    txs.push({ b: xp.id, t: "FII_INCOME", date: d(m, 14), a: "HGLG11", amt: 60 * 1.1 });
    if (m <= 11) txs.push({ b: btg.id, t: "FII_INCOME", date: d(m, 15), a: "MXRF11", amt: (m <= 5 ? 1700 : 1200) * 0.09 });
    if (m <= 6) txs.push({ b: xp.id, t: "FII_INCOME", date: d(m, 16), a: "KNRI11", amt: 40 * 1.0 });
    if (m % 3 === 0) txs.push({ b: xp.id, t: "DIVIDEND", date: d(m, 20), a: "PETR4", amt: 400 * 1.15 });
    if (m <= 12) txs.push({ b: xp.id, t: "DIVIDEND", date: d(m, 2), a: "ITUB4", amt: 400 * 0.0235 });
    if (m % 3 === 1) txs.push({ b: avenue.id, t: "DIVIDEND", date: d(m, 18), a: "AAPL", amt: 8 * 0.26, tax: 8 * 0.26 * 0.3, fx: 5.6 });
    if (m <= 4) txs.push({ b: avenue.id, t: "DIVIDEND", date: d(m, 15), a: "O", amt: 20 * 0.268, tax: 20 * 0.268 * 0.3, fx: 5.6 });
  }
  txs.push({ b: xp.id, t: "JCP", date: d(4, 25), a: "ITUB4", amt: 210, tax: 31.5 });
  txs.push({ b: btg.id, t: "DIVIDEND", date: d(3, 11), a: "WEGE3", amt: 45.6 });

  for (const t of txs) {
    const asset = t.a ? assets[t.a] : undefined;
    const currency = t.cur ?? asset?.cur ?? "BRL";
    await prisma.transaction.create({
      data: {
        portfolioId: t.p === "crypto" ? crypto.id : main.id,
        brokerAccountId: t.b,
        assetId: asset?.id ?? null,
        type: t.t,
        date: t.date,
        quantity: t.q ?? 0,
        unitPrice: t.px ?? 0,
        amount: t.amt ?? 0,
        fees: t.fees ?? 0,
        taxes: t.tax ?? 0,
        ratio: t.ratio ?? null,
        currency,
        fxRate: currency === "USD" ? (t.fx ?? 5.5) : 1,
      },
    });
  }
  console.log(`Demo: ${email} / demo1234 — ${txs.length} operações`);
}

async function main() {
  await seedBrokers();
  await seedDemo();
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
