"use client";
// The off-chain JSON a token's metadata URI points to. Untrusted, so:
// * only IPFS content is used (ipfs://CID or any https://host/ipfs/CID), always fetched from this
//   app's gateway: IPFS content is addressed by its hash, so it cannot change after launch, and token
//   creators never see visitors' IPs (a URI on any other host shows no image or description);
// * at most 64 KB of JSON; text is rendered by React (escaped), never as HTML.
export type OffChain = { image?: string; description?: string };

const GATEWAY = process.env.NEXT_PUBLIC_PINATA_GATEWAY || "gateway.pinata.cloud";
const MAX_JSON = 64 * 1024;
const cache = new Map<string, Promise<OffChain>>();

/** An IPFS reference on this app's gateway, or undefined. */
export function ipfsOnGateway(u: unknown): string | undefined {
  if (typeof u !== "string" || u.length > 300) return undefined;
  let path: string | undefined;
  if (u.startsWith("ipfs://")) path = u.slice(7).replace(/^ipfs\//, "");
  else {
    try {
      const url = new URL(u);
      if (url.protocol === "https:" && url.pathname.startsWith("/ipfs/")) path = url.pathname.slice(6);
    } catch {
      return undefined;
    }
  }
  // a CID (base32/base58) and optionally a sub-path of safe characters
  if (!path || !/^[A-Za-z0-9]{20,100}(\/[A-Za-z0-9._-]{1,100})*$/.test(path)) return undefined;
  return `https://${GATEWAY}/ipfs/${path}`;
}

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

/** Removes control, zero-width and text-direction characters (used to disguise names). */
export function clean(s: string): string {
  return s.replace(/[\u0000-\u0008\u000B-\u001F\u007F​-‏‪-‮⁠-⁩﻿]/g, "");
}
