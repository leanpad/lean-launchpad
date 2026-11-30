"use client";
import Link from "next/link";
import { CAP, spotPrice } from "@lean-launchpad/client";
import { TokenImage, useOffChain } from "./TokenImage";
import type { LaunchRow } from "@/lib/useLaunches";
import { ago, sol } from "@/lib/format";

export function LaunchCard({ curve, meta, i = 0, compact = false }: LaunchRow & { i?: number; compact?: boolean }) {
  const off = useOffChain(meta?.uri);
  const pct = Number((curve.sold * 10000n) / CAP) / 100;
  const mcap = BigInt(Math.round(spotPrice(curve) * 1e9)); // lamports for 1B tokens
  return (
    <Link href={`/token/${curve.mint}`} className={`card${compact ? " compact" : " rise"}`} style={{ "--i": Math.min(i, 12) } as React.CSSProperties}>
      <TokenImage src={off.image} seed={curve.mint} label={meta?.symbol} />
      <div className="info">
        <div className="name">{meta?.name ?? "Unnamed"} <span className="faint">${meta?.symbol}</span></div>
        <div className="meta"><span className="num">{sol(mcap, 2)} SOL mcap</span><span>{ago(curve.createdAt)}</span></div>
        <div className="bar" aria-label={`${pct.toFixed(1)}% of the curve sold`}><div style={{ width: `${pct}%` }} /></div>
        {!compact && <div className="meta"><span className="num">{pct.toFixed(1)}% sold</span></div>}
      </div>
    </Link>
  );
}
