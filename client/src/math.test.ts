import { test } from "node:test";
import assert from "node:assert/strict";
import { CAP } from "./constants";
import { quoteBuy, quoteSell } from "./math";

// The same numbers the Lean program produced in LiteSVM (tests/src/main.rs).
test("1 SOL buys 34,612,903,225,806 base units on a new curve", () => {
  assert.deepEqual(quoteBuy({ realSol: 0n, sold: 0n }, 1_000_000_000n), { cost: 1_000_000_000n, out: 34_612_903_225_806n });
});

test("selling half back pays 508,196,721 lamports", () => {
  assert.equal(quoteSell({ realSol: 1_000_000_000n, sold: 34_612_903_225_806n }, 17_306_451_612_903n), 508_196_721n);
});

test("a buy past the cap takes exactly what is left, for less than offered", () => {
  const s = { realSol: 1_000_000_000n, sold: 34_612_903_225_806n };
  const q = quoteBuy(s, 1000n * 1_000_000_000n);
  assert.equal(q.out, CAP - s.sold);
  assert.ok(q.cost < 1000n * 1_000_000_000n);
});

test("selling everything back never pays more than was paid in", () => {
  const s0 = { realSol: 0n, sold: 0n };
  const b = quoteBuy(s0, 7_777_777_777n);
  const back = quoteSell({ realSol: b.cost, sold: b.out }, b.out);
  assert.ok(back <= b.cost);
});

test("nothing for nothing", () => {
  assert.deepEqual(quoteBuy({ realSol: 0n, sold: 0n }, 0n), { cost: 0n, out: 0n });
  assert.equal(quoteSell({ realSol: 5n, sold: 5n }, 6n), 0n);
});
