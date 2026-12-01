// The browser's only RPC: forwards the JSON-RPC calls this app needs to Helius, whose key stays here.
//
// It is reachable by anyone, so it only does this app's work:
// * same-site browsers only: JSON content type (a cross-site page cannot send it without a CORS
//   preflight, which this route never approves), and a cross-site Origin / Sec-Fetch-Site is refused;
// * a per-IP rate limit (best effort, per instance: put Vercel's firewall rate limit in front too);
// * an allowlist of methods; getProgramAccounts only for this program's curves and Lean AMM's pools
//   (where curves graduate); transactions sent or simulated must involve this program or Lean AMM;
//   history limited to 300 signatures;
// * caches: the listings and signature lists for 5 s, and transactions of this program or Lean AMM
//   (they never change) up to a fixed size, so a busy token page costs Helius little.
import { NextResponse } from "next/server";
import { getAddressEncoder, type Address } from "@solana/kit";
import { allow, sameSite } from "@/lib/limits";

const PROGRAM_ID = process.env.NEXT_PUBLIC_PROGRAM_ID ?? "";
const PROGRAM_BYTES = PROGRAM_ID ? Buffer.from(getAddressEncoder().encode(PROGRAM_ID as Address)) : Buffer.alloc(0);
/** Lean AMM, where sold-out curves graduate (fixed in the program). */
const LEAN_AMM = "AMXwyCL9aEBrbEWdMEi1ro89VCwPhNrQPdeRkGCf9n8E";
const AMM_BYTES = Buffer.from(getAddressEncoder().encode(LEAN_AMM as Address));
const ALLOWED = new Set([
  "getAccountInfo",
  "getMultipleAccounts",
  "getProgramAccounts",
  "getBalance",
  "getLatestBlockhash",
  "getMinimumBalanceForRentExemption",
  "simulateTransaction",
  "sendTransaction",
  "getSignatureStatuses",
  "getBlockHeight",
  "getSignaturesForAddress",
  "getTransaction",
  "getRecentPrioritizationFees",
]);
// Counted per IP, and only for calls that reach Helius (cached answers are free). A token page's first
// chart load is ~125 calls; signing and sending have their own budget so reads can never block a trade.
const PER_MINUTE = 1200;
const SEND_PER_MINUTE = 120;
const SEND_METHODS = new Set(["sendTransaction", "simulateTransaction", "getLatestBlockhash", "getSignatureStatuses"]);
const CACHE_MS = 5000;
const cache = new Map<string, { at: number; body: string }>();
const txCache = new Map<string, string>();
const TX_CACHE_BYTES = 32 * 1024 * 1024;
let txCacheBytes = 0;

type Call = { jsonrpc: "2.0"; id: unknown; method: string; params?: unknown[] };

function refuse(id: unknown, message: string, status = 400) {
  return NextResponse.json({ jsonrpc: "2.0", id: id ?? null, error: { code: -32601, message } }, { status });
}

/** Stable JSON (sorted keys), so equivalent params share one cache entry. */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(",")}}`;
  }
  return JSON.stringify(v);
}

/** Does a base64 wire transaction reference this program? */
function involvesProgram(b64: unknown): boolean {
  if (typeof b64 !== "string" || b64.length > 4000 || PROGRAM_BYTES.length !== 32) return false;
  const tx = Buffer.from(b64, "base64");
  return tx.indexOf(PROGRAM_BYTES) >= 0 || tx.indexOf(AMM_BYTES) >= 0;
}

const isResult = (body: string) => {
  try {
    const j = JSON.parse(body);
    return j && !("error" in j) && j.result !== null && j.result !== undefined;
  } catch {
    return false;
  }
};

export async function POST(req: Request) {
  const upstream = process.env.HELIUS_RPC_URL;
  if (!upstream || PROGRAM_BYTES.length !== 32) return refuse(null, "RPC not configured", 500);
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) return refuse(null, "JSON only", 415);
  if (!sameSite(req)) return refuse(null, "cross-site requests are not allowed", 403);
  const text = await req.text();
  if (text.length > 16 * 1024) return refuse(null, "request too large", 413);
  let call: Call;
  try {
    call = JSON.parse(text);
  } catch {
    return refuse(null, "invalid JSON");
  }
  if (Array.isArray(call) || typeof call?.method !== "string") return refuse(null, "one call per request");
  if (!ALLOWED.has(call.method)) return refuse(call.id, `method not allowed: ${call.method}`);
  const p = Array.isArray(call.params) ? call.params : [];

  const gpa = call.method === "getProgramAccounts";
  if (gpa) {
    const filters = (p[1] as { filters?: { dataSize?: number }[] })?.filters;
    const curves = p[0] === PROGRAM_ID && filters?.some((f) => Number(f?.dataSize) === 104);
    const pools = p[0] === LEAN_AMM && filters?.some((f) => Number(f?.dataSize) === 256);
    if (!curves && !pools) return refuse(call.id, "getProgramAccounts only for this program's curves and Lean AMM's pools");
  }
  const sigs = call.method === "getSignaturesForAddress";
  if (sigs) {
    const limit = (p[1] as { limit?: unknown })?.limit;
    if (!Number.isInteger(limit) || (limit as number) < 1 || (limit as number) > 300) return refuse(call.id, "limit must be 1-300");
  }
  if ((call.method === "sendTransaction" || call.method === "simulateTransaction") && !involvesProgram(p[0])) {
    return refuse(call.id, "only transactions of this program");
  }
  if (call.method === "getRecentPrioritizationFees" && (!Array.isArray(p[0]) || p[0].length > 128)) {
    return refuse(call.id, "at most 128 addresses");
  }
  const isTx = call.method === "getTransaction";
  const key = gpa || sigs || isTx ? `${call.method}:${stable(p)}` : "";
  if (isTx) {
    const hit = txCache.get(key);
    if (hit) return cachedReply(hit, call.id);
  }
  if (gpa || sigs) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return cachedReply(hit.body, call.id);
  }

  const sending = SEND_METHODS.has(call.method);
  if (!allow(req, sending ? SEND_PER_MINUTE : PER_MINUTE, sending ? "rpc-send" : "rpc")) return refuse(call.id, "rate limited", 429);

  // Helius rate-limits bursts (HTTP 429): retry here, a few times with short pauses, so browsers rarely see it
  const payload = JSON.stringify({ jsonrpc: "2.0", id: call.id, method: call.method, params: p });
  let res = await upstreamFetch(upstream, payload);
  for (const wait of [250, 700, 1500]) {
    if (res.status !== 429) break;
    await new Promise((r) => setTimeout(r, wait + Math.random() * 150));
    res = await upstreamFetch(upstream, payload);
  }
  const body = await res.text();
  // only this program's transactions are kept, and only successful answers
  if (isTx && res.ok && body.length < 256 * 1024 && (body.includes(PROGRAM_ID) || body.includes(LEAN_AMM)) && isResult(body)) {
    txCache.set(key, body);
    txCacheBytes += body.length;
    while (txCacheBytes > TX_CACHE_BYTES) {
      const [k, v] = txCache.entries().next().value!;
      txCache.delete(k);
      txCacheBytes -= v.length;
    }
  }
  if ((gpa || sigs) && res.ok && isResult(body)) {
    cache.set(key, { at: Date.now(), body });
    if (cache.size > 500) cache.delete(cache.keys().next().value!);
  }
  return new NextResponse(body, { status: res.status, headers: { "content-type": "application/json" } });
}

function upstreamFetch(url: string, body: string) {
  return fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body, cache: "no-store" });
}

function cachedReply(body: string, id: unknown) {
  // same answer, with this request's id
  const parsed = JSON.parse(body);
  parsed.id = id;
  return NextResponse.json(parsed);
}
