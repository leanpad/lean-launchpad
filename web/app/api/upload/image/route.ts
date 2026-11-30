// Pins a token image to IPFS through Pinata. Only small PNG, JPEG, GIF or WebP images, checked by
// their first bytes, not by what the browser claims. The Pinata JWT stays on the server.
import { NextResponse } from "next/server";
import { allow, sameSite, ipfsUrl } from "@/lib/limits";

const MAX = 1024 * 1024;

function kind(b: Uint8Array): string | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return "image/gif";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  return null;
}

export async function POST(req: Request) {
  const jwt = process.env.PINATA_JWT;
  if (!jwt) return NextResponse.json({ error: "uploads not configured" }, { status: 500 });
  if (!sameSite(req)) return NextResponse.json({ error: "cross-site requests are not allowed" }, { status: 403 });
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("multipart/form-data")) return NextResponse.json({ error: "wrong content type" }, { status: 415 });
  if (!allow(req, 6, "upload")) return NextResponse.json({ error: "too many uploads, wait a minute" }, { status: 429 });
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX + 16 * 1024) return NextResponse.json({ error: "image must be at most 1 MB" }, { status: 413 });

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof Blob)) return NextResponse.json({ error: "no file" }, { status: 400 });
  if (file.size > MAX) return NextResponse.json({ error: "image must be at most 1 MB" }, { status: 413 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = kind(bytes);
  if (!type) return NextResponse.json({ error: "PNG, JPEG, GIF or WebP only" }, { status: 415 });

  const out = new FormData();
  out.append("file", new Blob([bytes], { type }), "image");
  out.append("pinataMetadata", JSON.stringify({ name: "lean-launchpad-image" }));
  const res = await fetch("https://api.pinata.cloud/pinning/pinFileToIPFS", {
    method: "POST",
    headers: { Authorization: `Bearer ${jwt}` },
    body: out,
  });
  if (!res.ok) return NextResponse.json({ error: `upload failed (${res.status})` }, { status: 502 });
  const { IpfsHash } = (await res.json()) as { IpfsHash: string };
  return NextResponse.json({ url: ipfsUrl(IpfsHash) });
}
