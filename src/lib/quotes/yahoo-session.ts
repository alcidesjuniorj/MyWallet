import "server-only";

/**
 * Sessão do Yahoo Finance (cookie + crumb), exigida pelo endpoint quoteSummary.
 * Fonte não oficial: qualquer falha devolve null e nunca quebra a tela.
 */

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36";
const TTL_MS = 6 * 60 * 60 * 1000;

export interface YahooSession {
  cookie: string;
  crumb: string;
}

let cached: { session: YahooSession; at: number } | null = null;
let inflight: Promise<YahooSession | null> | null = null;

async function create(): Promise<YahooSession | null> {
  try {
    const first = await fetch("https://fc.yahoo.com/", {
      headers: { "User-Agent": UA },
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    const cookie = first.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .filter(Boolean)
      .join("; ");
    if (!cookie) return null;
    const res = await fetch("https://query2.finance.yahoo.com/v1/test/getcrumb", {
      headers: { "User-Agent": UA, Cookie: cookie },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    const crumb = res.ok ? (await res.text()).trim() : "";
    if (!crumb || crumb.length > 64 || crumb.includes("<")) return null;
    return { cookie, crumb };
  } catch {
    return null;
  }
}

export async function yahooSession(force = false): Promise<YahooSession | null> {
  if (!force && cached && Date.now() - cached.at < TTL_MS) return cached.session;
  inflight ??= create().finally(() => {
    inflight = null;
  });
  const session = await inflight;
  cached = session ? { session, at: Date.now() } : null;
  return session;
}

export const YAHOO_UA = UA;
