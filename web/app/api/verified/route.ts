// The program's verified-build status, as OtterSec's verifier reports it (what Solscan and the Solana
// Explorer show). Fetched here on the server and cached for ten minutes, so visitors' browsers never
// contact a third party.
import { NextResponse } from "next/server";

const PROGRAM_ID = process.env.NEXT_PUBLIC_PROGRAM_ID ?? "";
const TTL = 10 * 60_000;
type Status = { verified: boolean; commit?: string; repo?: string; hash?: string; checkedAt?: string };
let cached: { at: number; value: Status } | null = null;

const hex = (x: unknown) => (typeof x === "string" && /^[0-9a-f]{40,64}$/.test(x) ? x : undefined);

export async function GET() {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(PROGRAM_ID)) return NextResponse.json({ error: "not configured" }, { status: 500 });
  if (!cached || Date.now() - cached.at > TTL) {
    try {
      const r = await fetch(`https://verify.osec.io/status/${PROGRAM_ID}`, { cache: "no-store", signal: AbortSignal.timeout(6000) });
      const j = await r.json();
      const repo = typeof j?.repo_url === "string" && j.repo_url.startsWith("https://github.com/") ? j.repo_url : undefined;
      cached = {
        at: Date.now(),
        value: {
          verified: j?.is_verified === true,
          commit: hex(j?.commit),
          repo,
          hash: hex(j?.on_chain_hash),
          checkedAt: typeof j?.last_verified_at === "string" ? j.last_verified_at : undefined,
        },
      };
    } catch {
      if (!cached) return NextResponse.json({ error: "unavailable" }, { status: 503 });
    }
  }
  return NextResponse.json(cached!.value, { headers: { "cache-control": "public, max-age=60, s-maxage=600" } });
}
