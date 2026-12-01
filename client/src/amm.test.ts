import { test } from "node:test";
import assert from "node:assert/strict";
import { address, getAddressEncoder } from "@solana/kit";
import { CAP, NATIVE_MINT, POOL_MAGIC, TOTAL } from "./constants";
import { decodePool, poolMcapSol, quoteAmm } from "./amm";
import { mcapSol } from "./trades";

test("quoteAmm is Lean AMM's swapStep: fee off what goes in, x·y = k on the rest, rounded down", () => {
  const resIn = 206_900_000_000_000n, resOut = 85_005_359_057n;
  assert.equal(quoteAmm(resIn, resOut, 1_000_000_000_000n, 0), (1_000_000_000_000n * resOut) / (resIn + 1_000_000_000_000n));
  const after = (1_000_000n * 9_970n) / 10_000n;
  assert.equal(quoteAmm(10_000_000n, 5_000_000n, 1_000_000n, 30), (after * 5_000_000n) / (10_000_000n + after));
  assert.equal(quoteAmm(0n, 5n, 1n, 0), 0n);
  assert.equal(quoteAmm(5n, 5n, 0n, 0), 0n);
});

test("a graduated pool's market cap is the curve's at the same price", () => {
  // at sell-out the curve's price is (V0 + R) / (T0 - CAP); the pool's R / (TOTAL - CAP): within 0.01%
  const R = 85_005_359_057n;
  const curve = mcapSol(R, CAP);
  const pool = poolMcapSol(TOTAL - CAP, R);
  assert.ok(Math.abs(pool / curve - 1) < 1e-4, `${pool} vs ${curve}`);
});

test("decodePool reads Lean AMM's 256-byte pool and refuses anything else", () => {
  const d = new Uint8Array(256);
  d.set(POOL_MAGIC, 0);
  d[12] = 30;
  const a = getAddressEncoder();
  const mint = address("GRXyvSf7hxEBNvVtoakz9yC9VFp3fHrsAMJ3nkSTZWGK");
  d.set(a.encode(mint), 16);
  d.set(a.encode(NATIVE_MINT), 48);
  new DataView(d.buffer).setBigUint64(208, 7n, true);
  new DataView(d.buffer).setBigUint64(216, 9n, true);
  const p = decodePool(address("11111111111111111111111111111111"), d)!;
  assert.equal(p.fee, 30);
  assert.equal(p.mintA, mint);
  assert.equal(p.mintB, NATIVE_MINT);
  assert.equal(p.resA, 7n);
  assert.equal(p.resB, 9n);
  assert.equal(decodePool(p.address, d.subarray(0, 255)), null);
  const bad = d.slice(); bad[0] = 0;
  assert.equal(decodePool(p.address, bad), null);
});
