// Shared by the browser and the server (link previews): which off-chain addresses this app uses, and how
// text from token creators is cleaned. See lib/meta.ts for why only IPFS content on this app's gateway.
export const GATEWAY = process.env.NEXT_PUBLIC_PINATA_GATEWAY || "gateway.pinata.cloud";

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

/** Removes control, zero-width and text-direction characters (used to disguise names). */
export function clean(s: string): string {
  return s.replace(/[\u0000-\u0008\u000B-\u001F\u007F​-‏‪-‮⁠-⁩﻿]/g, "");
}
