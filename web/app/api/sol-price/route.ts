// SOL's price in USD, for showing market caps in dollars (see lib/server/solPrice.ts).
import { NextResponse } from "next/server";
import { solUsd } from "@/lib/server/solPrice";

export async function GET() {
  const p = await solUsd();
  if (!p) return NextResponse.json({ error: "price unavailable" }, { status: 503 });
  return NextResponse.json(p, { headers: { "cache-control": "public, max-age=30, s-maxage=60" } });
}
