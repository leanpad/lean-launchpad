import { test } from "node:test";
import assert from "node:assert/strict";
import { PRIORITY_CAP, PRIORITY_FLOOR, pickPriorityFee } from "./send";

test("priority fee: floor when nothing was paid", () => {
  assert.equal(pickPriorityFee([]), PRIORITY_FLOOR);
  assert.equal(pickPriorityFee([0n, 0n, 0n]), PRIORITY_FLOOR);
});
test("priority fee: 75th percentile of what was paid, zeros ignored", () => {
  assert.equal(pickPriorityFee([0n, 100_000n, 200_000n, 300_000n, 400_000n]), 400_000n);
  assert.equal(pickPriorityFee([50_000n, 60_000n, 70_000n, 80_000n, 90_000n, 100_000n, 110_000n, 120_000n]), 110_000n);
});
test("priority fee: never above the cap", () => {
  assert.equal(pickPriorityFee([10n ** 12n]), PRIORITY_CAP);
});
