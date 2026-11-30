// SOL's price in USD, for showing market caps in dollars. Fetched here on the server (Jupiter's price API,
// CoinGecko if that fails) and cached for a minute, so visitors' browsers never contact a third party and
// every visitor shares one upstream call a minute.
import { NextResponse } from "next/server";

const SOL_MINT = "So11111111111111111111111111111111111111112";
const TTL = 60_000;
let cached: { usd: number; at: number } | null = null;
let pending: Promise<number | null> | null = null;

const sane = (x: unknown): x is number => typeof x === "number" && isFinite(x) && x > 0.01 && x < 1_000_000;

async function jupiter(): Promise<number | null> {
  const r = await fetch(`https://lite-api.jup.ag/price/v3?ids=${SOL_MINT}`, { cache: "no-store", signal: AbortSignal.timeout(5000) });
  const j = await r.json();
  const v = j?.[SOL_MINT]?.usdPrice;
  return sane(v) ? v : null;
}
async function coingecko(): Promise<number | null> {
  const r = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd", { cache: "no-store", signal: AbortSignal.timeout(5000) });
  const j = await r.json();
  const v = j?.solana?.usd;
  return sane(v) ? v : null;
}

async function fresh(): Promise<number | null> {
  for (const source of [jupiter, coingecko]) {
    try {
      const v = await source();
      if (v) return v;
    } catch { /* try the next source */ }
  }
  return null;
}

export async function GET() {
  if (!cached || Date.now() - cached.at > TTL) {
    pending ??= fresh().finally(() => { pending = null; });
    const v = await pending;
    if (v) cached = { usd: v, at: Date.now() };
  }
  if (!cached) return NextResponse.json({ error: "price unavailable" }, { status: 503 });
  return NextResponse.json(cached, { headers: { "cache-control": "public, max-age=30, s-maxage=60" } });
}
