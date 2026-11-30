// A launch's trades, read from the chain without an indexer: each buy or sell is a transaction that
// changes both the curve's lamports and the vault's tokens, and those balances before and after give
// the trade's size and the curve's state on each side of it, so the price, exactly.
import { getBase58Encoder, type Address, type Rpc, type Signature, type SolanaRpcApi } from "@solana/kit";
import { CURVE_SIZE, T0, TOTAL, V0 } from "./constants";
import type { Curve } from "./accounts";

export type Trade = {
  signature: string;
  time: number; // unix seconds
  side: "buy" | "sell";
  sol: bigint; // lamports in (buy) or out (sell)
  tokens: bigint; // base units
  trader: Address;
  mcapBefore: number; // SOL
  mcapAfter: number; // SOL
};

/** Market cap in SOL at a curve state: price per token times the fixed supply. */
export function mcapSol(realSol: bigint, sold: bigint): number {
  return (Number(V0 + realSol) / Number(T0 - sold)) * (Number(TOTAL) / 1e9);
}

async function pool<T, R>(items: T[], n: number, f: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await f(items[i]);
      }
    }),
  );
  return out;
}

/**
 * The curve's most recent trades, newest first: at most `limit`, or only those newer than `until`.
 * Only transactions that call `program`'s buy or sell on this curve count, and only when the balances
 * move the way that side moves them, so transfers or donations to the curve or vault are not trades.
 * Real SOL is the curve's lamports less its rent-exempt minimum (a donation to the curve shows as a
 * small rise from then on; it never rewrites earlier prices).
 * Limit: only the most recent `limit` (≤ 300) transactions that mention the curve are read.
 */
export async function fetchTrades(
  rpc: Rpc<SolanaRpcApi>,
  program: Address,
  curve: Curve,
  opts: { limit?: number; until?: string; concurrency?: number } = {},
): Promise<Trade[]> {
  const rent = await curveRent(rpc);
  const sigs = await rpc
    .getSignaturesForAddress(curve.address, {
      limit: opts.limit ?? 200,
      commitment: "confirmed",
      ...(opts.until ? { until: opts.until as Signature } : {}),
    })
    .send();
  const ok = sigs.filter((s) => s.err === null);
  const txs = await pool(ok, opts.concurrency ?? 4, (s) =>
    rpc
      .getTransaction(s.signature, { encoding: "json", maxSupportedTransactionVersion: 0, commitment: "confirmed" })
      .send(),
  );
  const trades: Trade[] = [];
  for (let i = 0; i < ok.length; i++) {
    const tx = txs[i];
    if (!tx?.meta || tx.meta.err) continue;
    const keys = [
      ...tx.transaction.message.accountKeys,
      ...(tx.meta.loadedAddresses?.writable ?? []),
      ...(tx.meta.loadedAddresses?.readonly ?? []),
    ];
    const ci = keys.indexOf(curve.address);
    const vi = keys.indexOf(curve.vault);
    if (ci < 0 || vi < 0) continue;
    // the program's own buy (1) or sell (2) on this curve, called directly by the transaction
    const ix = tx.transaction.message.instructions.find(
      (x) => keys[x.programIdIndex] === program && x.accounts[1] === ci && [1, 2].includes(b58.encode(x.data)[0]),
    );
    if (!ix) continue;
    const op = b58.encode(ix.data)[0];
    const bal = (list: typeof tx.meta.preTokenBalances) => {
      const b = list?.find((x) => x.accountIndex === vi && x.mint === curve.mint);
      return b ? BigInt(b.uiTokenAmount.amount) : null;
    };
    // before the launch's first buy the vault did not exist yet: it then held the whole supply
    const tokPre = bal(tx.meta.preTokenBalances) ?? TOTAL;
    const tokPost = bal(tx.meta.postTokenBalances);
    if (tokPost === null) continue;
    const realOf = (l: bigint) => (l > rent ? l - rent : 0n);
    const realPre = realOf(BigInt(tx.meta.preBalances[ci]));
    const realPost = realOf(BigInt(tx.meta.postBalances[ci]));
    const buy = op === 1;
    // a buy moves SOL in and tokens out; a sell the reverse. Anything else is not a plain trade.
    if (buy ? !(tokPost < tokPre && realPost > realPre) : !(tokPost > tokPre && realPost < realPre)) continue;
    trades.push({
      signature: ok[i].signature,
      time: Number(tx.blockTime ?? ok[i].blockTime ?? 0n),
      side: buy ? "buy" : "sell",
      sol: buy ? realPost - realPre : realPre - realPost,
      tokens: buy ? tokPre - tokPost : tokPost - tokPre,
      trader: keys[ix.accounts[0]] as Address,
      mcapBefore: mcapSol(realPre, TOTAL - tokPre),
      mcapAfter: mcapSol(realPost, TOTAL - tokPost),
    });
  }
  return trades;
}

const b58 = getBase58Encoder();
let rentCache: bigint | undefined;
async function curveRent(rpc: Rpc<SolanaRpcApi>): Promise<bigint> {
  rentCache ??= await rpc.getMinimumBalanceForRentExemption(BigInt(CURVE_SIZE)).send();
  return rentCache;
}

export type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };

/** OHLC candles of market cap (SOL) and SOL volume, from trades in any order, `seconds` per candle. */
export function toCandles(trades: Trade[], seconds: number): Candle[] {
  const sorted = [...trades].sort((a, b) => a.time - b.time);
  const out: Candle[] = [];
  for (const t of sorted) {
    const bucket = Math.floor(t.time / seconds) * seconds;
    const last = out[out.length - 1];
    const vol = Number(t.sol) / 1e9;
    if (last && last.time === bucket) {
      last.high = Math.max(last.high, t.mcapBefore, t.mcapAfter);
      last.low = Math.min(last.low, t.mcapBefore, t.mcapAfter);
      last.close = t.mcapAfter;
      last.volume += vol;
    } else {
      const open = last ? last.close : t.mcapBefore;
      out.push({
        time: bucket,
        open,
        high: Math.max(open, t.mcapBefore, t.mcapAfter),
        low: Math.min(open, t.mcapBefore, t.mcapAfter),
        close: t.mcapAfter,
        volume: vol,
      });
    }
  }
  return out;
}
