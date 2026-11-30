// Pins a token's metadata JSON ({ name, symbol, description, image }) to IPFS through Pinata. The
// image must be one this app pinned (on the configured gateway).
import { NextResponse } from "next/server";
import { allow, sameSite, gateway, ipfsUrl } from "@/lib/limits";

const bytes = (s: string) => new TextEncoder().encode(s).length;

export async function POST(req: Request) {
  const jwt = process.env.PINATA_JWT;
  if (!jwt) return NextResponse.json({ error: "uploads not configured" }, { status: 500 });
  if (!sameSite(req)) return NextResponse.json({ error: "cross-site requests are not allowed" }, { status: 403 });
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) return NextResponse.json({ error: "wrong content type" }, { status: 415 });
  if (!allow(req, 6, "upload")) return NextResponse.json({ error: "too many uploads, wait a minute" }, { status: 429 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const symbol = typeof body?.symbol === "string" ? body.symbol.trim() : "";
  const description = typeof body?.description === "string" ? body.description.trim() : "";
  const image = typeof body?.image === "string" ? body.image : "";
  if (!name || bytes(name) > 32) return NextResponse.json({ error: "name: 1-32 bytes" }, { status: 400 });
  if (!symbol || bytes(symbol) > 10) return NextResponse.json({ error: "symbol: 1-10 bytes" }, { status: 400 });
  if (bytes(description) > 1000) return NextResponse.json({ error: "description: at most 1000 bytes" }, { status: 400 });
  if (!image.startsWith(`https://${gateway()}/ipfs/`)) return NextResponse.json({ error: "image must be uploaded here first" }, { status: 400 });

  const res = await fetch("https://api.pinata.cloud/pinning/pinJSONToIPFS", {
    method: "POST",
    headers: { Authorization: `Bearer ${jwt}`, "content-type": "application/json" },
    body: JSON.stringify({
      pinataContent: { name, symbol, description, image },
      pinataMetadata: { name: `lean-launchpad-${symbol}` },
    }),
  });
  if (!res.ok) return NextResponse.json({ error: `upload failed (${res.status})` }, { status: 502 });
  const { IpfsHash } = (await res.json()) as { IpfsHash: string };
  return NextResponse.json({ url: ipfsUrl(IpfsHash) });
}
