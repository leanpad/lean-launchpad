// What a link preview shows about a token, read on the server (Helius, through HELIUS_RPC_URL) and cached
// for a minute per token. The same rules as the app: only curves made by this program with its canonical
// bump, only IPFS content on this app's gateway, and creators' text cleaned of disguising characters.
import { address, isAddress } from "@solana/kit";
import { CAP, createConnection, fetchMetadata, findCurveByMint, findPoolForMint, hasCanonicalBump, mcapSol, poolMcapSol } from "@lean-launchpad/client";
import { PROGRAM_ID } from "@/lib/config";
import { clean, ipfsOnGateway } from "@/lib/ipfs";

export type TokenSummary = {
  mint: string;
  name: string;
  symbol: string;
  description?: string;
  image?: string; // an https URL on this app's IPFS gateway
  mcapSol: number;
  pct: number; // of the curve's cap sold
  graduated: boolean; // trading on Lean AMM, mcap at the pool's price
};

const TTL = 60_000;
const cache = new Map<string, { at: number; value: Promise<TokenSummary | null> }>();

export function tokenSummary(mint: string): Promise<TokenSummary | null> {
  const hit = cache.get(mint);
  if (hit && Date.now() - hit.at < TTL) return hit.value;
  const value = load(mint).catch(() => null);
  cache.set(mint, { at: Date.now(), value });
  if (cache.size > 2000) cache.delete(cache.keys().next().value!);
  return value;
}

async function load(mint: string): Promise<TokenSummary | null> {
  const url = process.env.HELIUS_RPC_URL;
  if (!url || !isAddress(mint)) return null;
  const { rpc } = createConnection(url);
  const curve = await findCurveByMint(rpc, PROGRAM_ID, address(mint));
  if (!curve || !(await hasCanonicalBump(PROGRAM_ID, curve))) return null;
  const [md] = await fetchMetadata(rpc, [curve.mint]);
  const [off, pool] = await Promise.all([
    md?.uri ? offChain(md.uri) : Promise.resolve({} as { image?: string; description?: string }),
    curve.graduated ? findPoolForMint(rpc, curve.mint).catch(() => null) : Promise.resolve(null),
  ]);
  return {
    mint,
    name: clean(md?.name ?? "").slice(0, 48) || "Unnamed token",
    symbol: clean(md?.symbol ?? "").slice(0, 16),
    description: off.description,
    image: off.image,
    mcapSol: curve.graduated && pool ? poolMcapSol(pool.resA, pool.resB) : mcapSol(curve.realSol, curve.sold),
    pct: Math.min(100, Number((curve.sold * 10000n) / CAP) / 100),
    graduated: curve.graduated,
  };
}

async function offChain(uri: string): Promise<{ image?: string; description?: string }> {
  const at = ipfsOnGateway(uri);
  if (!at) return {};
  try {
    const r = await fetch(at, { signal: AbortSignal.timeout(4000), next: { revalidate: 3600 } });
    if (!r.ok) return {};
    const text = await r.text();
    if (text.length > 64 * 1024) return {};
    const j = JSON.parse(text) as Record<string, unknown>;
    return {
      image: ipfsOnGateway(j?.image),
      description: typeof j?.description === "string" ? clean(j.description).slice(0, 200) : undefined,
    };
  } catch {
    return {};
  }
}
