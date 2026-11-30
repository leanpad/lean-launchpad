// Best-effort per-IP limits for the API routes, per serverless instance (instances do not share
// memory). They slow abuse; for a hard limit, add a rate-limit rule in Vercel's firewall.
const hits = new Map<string, number[]>();

export function allow(req: Request, perMinute: number, bucket = "default"): boolean {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  // IPv6 users get a whole /64: rotating addresses inside it does not reset their limit
  const who = ip.includes(":") ? ip.split(":").slice(0, 4).join(":") : ip;
  const key = `${bucket}:${who}`;
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= perMinute) return false;
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 10_000) hits.delete(hits.keys().next().value!);
  return true;
}

/** Same-site browser requests only (see /api/rpc). */
export function sameSite(req: Request): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return false;
  const origin = req.headers.get("origin");
  if (origin) {
    try {
      if (new URL(origin).host !== req.headers.get("host")) return false;
    } catch {
      return false;
    }
  }
  return true;
}

export const gateway = () => process.env.NEXT_PUBLIC_PINATA_GATEWAY || process.env.PINATA_GATEWAY || "gateway.pinata.cloud";
export const ipfsUrl = (cid: string) => `https://${gateway()}/ipfs/${cid}`;
