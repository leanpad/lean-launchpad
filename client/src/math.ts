// The formulas of Launchpad/Math.lean on bigints, so quotes match the program to the unit.
import { CAP, T0, V0 } from "./constants";

export type CurveNumbers = { realSol: bigint; sold: bigint };

/** A buy offering at most `maxIn` lamports: what it costs and how many tokens it gets. */
export function quoteBuy({ realSol, sold }: CurveNumbers, maxIn: bigint): { cost: bigint; out: bigint } {
  if (maxIn <= 0n || sold >= CAP) return { cost: 0n, out: 0n };
  const vSol = V0 + realSol;
  const vTok = T0 - sold;
  const rem = CAP - sold;
  const out = (maxIn * vTok) / (vSol + maxIn);
  if (out <= rem) return { cost: maxIn, out };
  const d = T0 - CAP;
  return { cost: (rem * vSol + d - 1n) / d, out: rem };
}

/** A sell of `t` tokens: the lamports it pays. */
export function quoteSell({ realSol, sold }: CurveNumbers, t: bigint): bigint {
  if (t <= 0n || t > sold) return 0n;
  return (t * (V0 + realSol)) / (T0 - sold + t);
}

/** Spot price in lamports per whole token (10^6 base units). */
export function spotPrice({ realSol, sold }: CurveNumbers): number {
  return (Number(V0 + realSol) / Number(T0 - sold)) * 1e6;
}

/** Minimum after slippage, `bps` in basis points (100 = 1%). */
export function withSlippage(x: bigint, bps: number): bigint {
  return (x * BigInt(10_000 - bps)) / 10_000n;
}
