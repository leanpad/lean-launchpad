export const LAMPORTS = 1_000_000_000n;
export const TOKEN_UNIT = 1_000_000n;

/** lamports -> "1.2345" SOL */
export function sol(l: bigint, digits = 4): string {
  const n = Number(l) / 1e9;
  return n.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

/** token base units -> "12.3M" */
export function tokens(t: bigint): string {
  const n = Number(t) / 1e6;
  return n.toLocaleString("en-US", { notation: n >= 100_000 ? "compact" : "standard", maximumFractionDigits: 2 });
}

/** "1.5" SOL -> lamports, or null. At most 9 decimals. */
export function parseSol(s: string): bigint | null {
  return parseDecimal(s, 9);
}
/** "1000.5" tokens -> base units, or null. At most 6 decimals. */
export function parseTokens(s: string): bigint | null {
  return parseDecimal(s, 6);
}
function parseDecimal(s: string, decimals: number): bigint | null {
  const t = s.trim();
  if (!/^\d*\.?\d*$/.test(t) || t === "" || t === ".") return null;
  const [i, f = ""] = t.split(".");
  if (f.length > decimals) return null;
  if ((i || "0").length > 20) return null;
  const v = BigInt(i || "0") * 10n ** BigInt(decimals) + BigInt((f + "0".repeat(decimals)).slice(0, decimals) || "0");
  return v > 0xffff_ffff_ffff_ffffn ? null : v; // a u64 on chain: larger amounts are refused, never wrapped
}
/** base units -> plain decimal string for an input box */
export function toInput(x: bigint, decimals: number): string {
  const d = 10n ** BigInt(decimals);
  const f = (x % d).toString().padStart(decimals, "0").replace(/0+$/, "");
  return `${x / d}${f ? "." + f : ""}`;
}

export const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

export function ago(unix: number): string {
  const s = Math.max(0, Math.floor(Date.now() / 1000 - unix));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

const SUB = "₀₁₂₃₄₅₆₇₈₉";
/** A small price the way trading apps write it: 0.0000000284 → "0.0₇284" (seven zeros after the point). */
export function tinyPrice(x: number, sig = 3): string {
  if (!isFinite(x) || x <= 0) return "0";
  if (x >= 0.001) return x.toPrecision(sig);
  const zeros = Math.floor(-Math.log10(x)); // e.g. 2.84e-8 → 7 zeros after "0."
  const digits = Math.round(x * 10 ** (zeros + sig)).toString().slice(0, sig);
  return `0.0${String(zeros).split("").map((d) => SUB[+d]).join("")}${digits}`;
}
