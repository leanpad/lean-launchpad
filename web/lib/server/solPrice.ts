// SOL's price in USD, fetched on the server only (Jupiter's price API, CoinGecko if that fails) and cached
// for a minute, so visitors' browsers never contact a third party and all of them share one upstream call.
const SOL_MINT = "So11111111111111111111111111111111111111112";
const TTL = 60_000;
let cached: { usd: number; at: number } | null = null;
let pending: Promise<number | null> | null = null;

const sane = (x: unknown): x is number => typeof x === "number" && isFinite(x) && x > 0.01 && x < 1_000_000;

async function jupiter(): Promise<number | null> {
  const r = await fetch(`https://lite-api.jup.ag/price/v3?ids=${SOL_MINT}`, { cache: "no-store", signal: AbortSignal.timeout(5000) });
  const v = (await r.json())?.[SOL_MINT]?.usdPrice;
  return sane(v) ? v : null;
}
async function coingecko(): Promise<number | null> {
  const r = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd", { cache: "no-store", signal: AbortSignal.timeout(5000) });
  const v = (await r.json())?.solana?.usd;
  return sane(v) ? v : null;
}

/** The last known price (at most a minute old when a source answers), or null if none ever did. */
export async function solUsd(): Promise<{ usd: number; at: number } | null> {
  if (!cached || Date.now() - cached.at > TTL) {
    pending ??= (async () => {
      for (const source of [jupiter, coingecko]) {
        try {
          const v = await source();
          if (v) return v;
        } catch { /* try the next source */ }
      }
      return null;
    })().finally(() => { pending = null; });
    const v = await pending;
    if (v) cached = { usd: v, at: Date.now() };
  }
  return cached;
}
