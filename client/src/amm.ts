// Graduation to Lean AMM, and trading a graduated token there. Layouts are Lean AMM's
// (vendor/lean-amm/LeanAmm/Program.lean's header; its mainnet binary runs in tests/src/main.rs) and
// Launchpad/Program.lean's `Graduate`.
import {
  generateKeyPairSigner,
  getAddressEncoder,
  getBase58Decoder,
  getBase58Encoder,
  getBase64Encoder,
  getProgramDerivedAddress,
  address,
  type Address,
  type Instruction,
  type Rpc,
  type Signature,
  type SolanaRpcApi,
  type TransactionSigner,
} from "@solana/kit";
import { ATA_PROGRAM, DECIMALS, LEAN_AMM, NATIVE_MINT, POOL_MAGIC, POOL_SIZE, SYSTEM_PROGRAM, TOKEN_2022, TOKEN_PROGRAM, TOTAL } from "./constants";
import { cat, createAccount, findAta, findCurveAuthority, ro, rs, u32, u64, w, ws } from "./instructions";
import type { Curve } from "./accounts";
import type { Trade } from "./trades";

const addr = getAddressEncoder();
const enc = new TextEncoder();
const b58d = getBase58Decoder();
/** base58 text (instruction data in "json" transactions) to bytes */
const b58bytes = getBase58Encoder();
const b64 = getBase64Encoder();

// ---------------------------------------------------------------- addresses

/** A pool's authority: ["auth", pool] of Lean AMM. It owns the pool's vaults and mints its LP token. */
export function findPoolAuthority(pool: Address) {
  return getProgramDerivedAddress({ programAddress: LEAN_AMM, seeds: [enc.encode("auth"), addr.encode(pool)] });
}

/** The associated token account of `owner` for `mint` under `tokenProgram` (SPL Token for SOL and LP). */
export async function findAtaOf(owner: Address, mint: Address, tokenProgram: Address): Promise<Address> {
  const [a] = await getProgramDerivedAddress({
    programAddress: ATA_PROGRAM,
    seeds: [addr.encode(owner), addr.encode(tokenProgram), addr.encode(mint)],
  });
  return a;
}

// ---------------------------------------------------------------- pools

export type Pool = {
  address: Address;
  fee: number; // hundredths of a percent
  mintA: Address; // the token
  mintB: Address; // wrapped SOL
  vaultA: Address;
  vaultB: Address;
  lpMint: Address;
  auth: Address;
  resA: bigint; // tokens, base units
  resB: bigint; // lamports
};

function readU64(d: Uint8Array, o: number): bigint {
  return new DataView(d.buffer, d.byteOffset, d.byteLength).getBigUint64(o, true);
}
const readAddr = (d: Uint8Array, o: number) => address(b58d.decode(d.subarray(o, o + 32)));

export function decodePool(at: Address, data: Uint8Array): Pool | null {
  if (data.length !== POOL_SIZE) return null;
  for (let i = 0; i < 8; i++) if (data[i] !== POOL_MAGIC[i]) return null;
  return {
    address: at,
    fee: data[12] | (data[13] << 8),
    mintA: readAddr(data, 16),
    mintB: readAddr(data, 48),
    vaultA: readAddr(data, 80),
    vaultB: readAddr(data, 112),
    lpMint: readAddr(data, 144),
    auth: readAddr(data, 176),
    resA: readU64(data, 208),
    resB: readU64(data, 216),
  };
}

const bytesOf = (d: unknown) => b64.encode((d as [string, string])[0]) as Uint8Array;

/** Lean AMM's pools of `mint` against wrapped SOL; a graduation opens exactly one per token. Anyone can
open more pools of the same pair, so the app uses the one with the most SOL. */
export async function findPoolForMint(rpc: Rpc<SolanaRpcApi>, mint: Address): Promise<Pool | null> {
  const res = await rpc
    .getProgramAccounts(LEAN_AMM, {
      encoding: "base64",
      commitment: "confirmed",
      filters: [
        { dataSize: BigInt(POOL_SIZE) },
        { memcmp: { offset: 16n, bytes: mint as never, encoding: "base58" } },
        { memcmp: { offset: 48n, bytes: NATIVE_MINT as never, encoding: "base58" } },
      ],
    })
    .send();
  let best: Pool | null = null;
  for (const { pubkey, account } of res) {
    const p = decodePool(pubkey, bytesOf(account.data));
    if (p && p.mintA === mint && p.mintB === NATIVE_MINT && (!best || p.resB > best.resB)) best = p;
  }
  return best;
}

/** The pool's state, read fresh. */
export async function fetchPool(rpc: Rpc<SolanaRpcApi>, at: Address): Promise<Pool | null> {
  const { value } = await rpc.getAccountInfo(at, { encoding: "base64", commitment: "confirmed" }).send();
  if (!value || value.owner !== LEAN_AMM) return null;
  return decodePool(at, bytesOf(value.data));
}

/** Market cap in SOL at the pool's price: SOL per token times the fixed supply. */
export function poolMcapSol(resA: bigint, resB: bigint): number {
  if (resA === 0n) return 0;
  return (Number(resB) / 1e9 / (Number(resA) / 10 ** DECIMALS)) * (Number(TOTAL) / 10 ** DECIMALS);
}

/** Lean AMM's swap formula (`swapStep`): what `amountIn` pays out, the fee taken from what goes in. */
export function quoteAmm(resIn: bigint, resOut: bigint, amountIn: bigint, fee: number): bigint {
  if (resIn === 0n || resOut === 0n || amountIn <= 0n) return 0n;
  const inAfterFee = (amountIn * BigInt(10000 - fee)) / 10000n;
  const out = (inAfterFee * resOut) / (resIn + inAfterFee);
  return out < resOut ? out : 0n;
}

// ---------------------------------------------------------------- graduation

/** SPL Token `InitializeMint2`, no freeze authority. */
function initMint2Classic(mint: Address, decimals: number, authority: Address): Instruction {
  return { programAddress: TOKEN_PROGRAM, accounts: [w(mint)], data: cat([20, decimals], addr.encode(authority), [0]) };
}

export function createAtaIdempotentOf(payer: TransactionSigner, ata: Address, owner: Address, mint: Address, tokenProgram: Address): Instruction {
  return {
    programAddress: ATA_PROGRAM,
    accounts: [ws(payer), w(ata), ro(owner), ro(mint), ro(SYSTEM_PROGRAM), ro(tokenProgram)],
    data: new Uint8Array([1]),
  };
}

export type Graduation = { instructions: Instruction[]; pool: Address; rent: bigint };

/**
 * Everything a sold-out curve's graduation needs, in one transaction that `payer` pays for (≈ 0.0125 SOL
 * of rent, kept in the pool's accounts): the pool (a new keypair, which signs), its LP mint, its two
 * vaults, the curve authority's wrapped-SOL and LP accounts, then the program's `Graduate`.
 */
export async function buildGraduation(rpc: Rpc<SolanaRpcApi>, program: Address, curve: Curve, payer: TransactionSigner): Promise<Graduation> {
  const [poolKp, lpKp] = await Promise.all([generateKeyPairSigner(), generateKeyPairSigner()]);
  const [[auth], [poolAuth, poolBump], rentPool, rentMint] = await Promise.all([
    findCurveAuthority(program, curve.address),
    findPoolAuthority(poolKp.address),
    rpc.getMinimumBalanceForRentExemption(BigInt(POOL_SIZE)).send(),
    rpc.getMinimumBalanceForRentExemption(82n).send(),
  ]);
  const [vaultA, vaultB, wsol, lp] = await Promise.all([
    findAtaOf(poolAuth, curve.mint, TOKEN_2022),
    findAtaOf(poolAuth, NATIVE_MINT, TOKEN_PROGRAM),
    findAtaOf(auth, NATIVE_MINT, TOKEN_PROGRAM),
    findAtaOf(auth, lpKp.address, TOKEN_PROGRAM),
  ]);
  const graduate: Instruction = {
    programAddress: program,
    accounts: [
      ws(poolKp), w(poolAuth), w(curve.address), w(auth), ro(curve.mint), ro(NATIVE_MINT),
      w(vaultA), w(vaultB), w(lpKp.address), w(curve.vault), w(wsol), w(lp),
      ro(SYSTEM_PROGRAM), ro(TOKEN_PROGRAM), ro(TOKEN_2022), ro(LEAN_AMM),
    ],
    data: new Uint8Array([3, poolBump]),
  };
  return {
    pool: poolKp.address,
    rent: rentPool + rentMint,
    instructions: [
      createAccount(payer, poolKp, rentPool, POOL_SIZE, LEAN_AMM),
      createAccount(payer, lpKp, rentMint, 82, TOKEN_PROGRAM),
      initMint2Classic(lpKp.address, 6, poolAuth),
      createAtaIdempotentOf(payer, vaultA, poolAuth, curve.mint, TOKEN_2022),
      createAtaIdempotentOf(payer, vaultB, poolAuth, NATIVE_MINT, TOKEN_PROGRAM),
      createAtaIdempotentOf(payer, wsol, auth, NATIVE_MINT, TOKEN_PROGRAM),
      createAtaIdempotentOf(payer, lp, auth, lpKp.address, TOKEN_PROGRAM),
      graduate,
    ],
  };
}

// ---------------------------------------------------------------- trading on the pool

function systemTransfer(from: TransactionSigner, to: Address, lamports: bigint): Instruction {
  return { programAddress: SYSTEM_PROGRAM, accounts: [ws(from), w(to)], data: cat(u32(2), u64(lamports)) };
}
const syncNative = (acc: Address): Instruction => ({ programAddress: TOKEN_PROGRAM, accounts: [w(acc)], data: new Uint8Array([17]) });
/** SPL Token `CloseAccount`: a wrapped-SOL account closed unwraps all of it to `owner`. */
const closeAccount = (acc: Address, owner: TransactionSigner): Instruction => ({
  programAddress: TOKEN_PROGRAM,
  accounts: [w(acc), w(owner.address), rs(owner)],
  data: new Uint8Array([9]),
});

/** Lean AMM `Swap` [2, direction, amountIn, minOut]: direction 0 sells the token for SOL, 1 buys it. */
function ammSwap(user: TransactionSigner, p: Pool, buy: boolean, userToken: Address, userWsol: Address, amountIn: bigint, minOut: bigint): Instruction {
  const [mintIn, mintOut, vaultIn, vaultOut, fromAcc, toAcc, progIn, progOut] = buy
    ? [p.mintB, p.mintA, p.vaultB, p.vaultA, userWsol, userToken, TOKEN_PROGRAM, TOKEN_2022]
    : [p.mintA, p.mintB, p.vaultA, p.vaultB, userToken, userWsol, TOKEN_2022, TOKEN_PROGRAM];
  return {
    programAddress: LEAN_AMM,
    accounts: [rs(user), w(p.address), ro(p.auth), ro(mintIn), ro(mintOut), w(vaultIn), w(vaultOut), w(fromAcc), w(toAcc), ro(progIn), ro(progOut)],
    data: cat([2, buy ? 1 : 0], u64(amountIn), u64(minOut)),
  };
}

/**
 * A trade of a graduated token on its pool, SOL wrapped and unwrapped in the same transaction: a buy
 * pays `amountIn` lamports for at least `minOut` tokens, a sell pays `amountIn` tokens for at least
 * `minOut` lamports. The user's wrapped-SOL account is closed at the end (any wrapped SOL in it returns
 * to the user as SOL).
 */
export async function ammTradeInstructions(user: TransactionSigner, p: Pool, buy: boolean, amountIn: bigint, minOut: bigint): Promise<Instruction[]> {
  const [token, wsol] = await Promise.all([findAta(user.address, p.mintA), findAtaOf(user.address, NATIVE_MINT, TOKEN_PROGRAM)]);
  const ixs: Instruction[] = [createAtaIdempotentOf(user, wsol, user.address, NATIVE_MINT, TOKEN_PROGRAM)];
  if (buy) {
    ixs.push(createAtaIdempotentOf(user, token, user.address, p.mintA, TOKEN_2022), systemTransfer(user, wsol, amountIn), syncNative(wsol));
  }
  ixs.push(ammSwap(user, p, buy, token, wsol, amountIn, minOut), closeAccount(wsol, user));
  return ixs;
}

// ---------------------------------------------------------------- the pool's trades

async function inPool<T, R>(items: T[], n: number, f: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await f(items[i]); }
  }));
  return out;
}

/**
 * The pool's swaps, newest first (at most `limit`, or those newer than `until`), as trades: read from
 * the pool vaults' balances before and after each transaction that calls Lean AMM's `Swap` on it, so
 * the price on each side is the pool's own. The graduation's deposit is not a trade.
 */
export async function fetchPoolTrades(
  rpc: Rpc<SolanaRpcApi>,
  p: Pool,
  opts: { limit?: number; until?: string; concurrency?: number } = {},
): Promise<Trade[]> {
  const sigs = await rpc
    .getSignaturesForAddress(p.address, { limit: opts.limit ?? 200, commitment: "confirmed", ...(opts.until ? { until: opts.until as Signature } : {}) })
    .send();
  const ok = sigs.filter((s) => s.err === null);
  const txs = await inPool(ok, opts.concurrency ?? 4, (s) =>
    rpc.getTransaction(s.signature, { encoding: "json", maxSupportedTransactionVersion: 0, commitment: "confirmed" }).send(),
  );
  const trades: Trade[] = [];
  for (let i = 0; i < ok.length; i++) {
    const tx = txs[i];
    if (!tx?.meta || tx.meta.err) continue;
    const keys = [...tx.transaction.message.accountKeys, ...(tx.meta.loadedAddresses?.writable ?? []), ...(tx.meta.loadedAddresses?.readonly ?? [])];
    const pi = keys.indexOf(p.address);
    const ai = keys.indexOf(p.vaultA);
    const bi = keys.indexOf(p.vaultB);
    if (pi < 0 || ai < 0 || bi < 0) continue;
    // a swap on this pool, whether the transaction calls Lean AMM itself or through another program
    const isSwap = (x: { programIdIndex: number; accounts: readonly number[]; data: string }) =>
      keys[x.programIdIndex] === LEAN_AMM && x.accounts[1] === pi && b58bytes.encode(x.data)[0] === 2;
    const direct = tx.transaction.message.instructions.find(isSwap);
    const inner = (tx.meta.innerInstructions ?? []).flatMap((g) => g.instructions).find(isSwap);
    const ix = direct ?? inner;
    if (!ix) continue;
    const bal = (list: typeof tx.meta.preTokenBalances, idx: number) => {
      const b = list?.find((x) => x.accountIndex === idx);
      return b ? BigInt(b.uiTokenAmount.amount) : null;
    };
    const aPre = bal(tx.meta.preTokenBalances, ai), aPost = bal(tx.meta.postTokenBalances, ai);
    const bPre = bal(tx.meta.preTokenBalances, bi), bPost = bal(tx.meta.postTokenBalances, bi);
    if (aPre === null || aPost === null || bPre === null || bPost === null) continue;
    const buy = bPost > bPre && aPost < aPre;
    const sell = bPost < bPre && aPost > aPre;
    if (!buy && !sell) continue;
    trades.push({
      signature: ok[i].signature,
      time: Number(tx.blockTime ?? ok[i].blockTime ?? 0n),
      side: buy ? "buy" : "sell",
      sol: buy ? bPost - bPre : bPre - bPost,
      tokens: buy ? aPre - aPost : aPost - aPre,
      trader: keys[ix.accounts[0]] as Address,
      mcapBefore: poolMcapSol(aPre, bPre),
      mcapAfter: poolMcapSol(aPost, bPost),
    });
  }
  return trades;
}
