"use client";
// The off-chain JSON a token's metadata URI points to. Untrusted, so:
// * only IPFS content is used (ipfs://CID or any https://host/ipfs/CID), always fetched from this
//   app's gateway: IPFS content is addressed by its hash, so it cannot change after launch, and token
//   creators never see visitors' IPs (a URI on any other host shows no image or description);
// * at most 64 KB of JSON; text is rendered by React (escaped), never as HTML.
export type OffChain = { image?: string; description?: string };

import { clean, ipfsOnGateway } from "./ipfs";
export { clean, ipfsOnGateway };

const MAX_JSON = 64 * 1024;
const cache = new Map<string, Promise<OffChain>>();

export function fetchOffChain(uri: string): Promise<OffChain> {
  let p = cache.get(uri);
  if (!p) {
    const url = ipfsOnGateway(uri);
    p = !url
      ? Promise.resolve({})
      : fetch(url, { signal: AbortSignal.timeout(25_000), referrerPolicy: "no-referrer" })
          .then(async (r) => {
            if (!r.ok) throw new Error(String(r.status));
            if (Number(r.headers.get("content-length") ?? 0) > MAX_JSON) return {};
            const text = await r.text();
            if (text.length > MAX_JSON) return {};
            const j = JSON.parse(text) as Record<string, unknown>;
            return {
              image: ipfsOnGateway(j?.image),
              description: typeof j?.description === "string" ? clean(j.description).slice(0, 1000) : undefined,
            };
          })
          .catch(() => {
            cache.delete(uri); // a slow or failed gateway is tried again next time
            return {};
          });
    cache.set(uri, p);
  }
  return p;
}
