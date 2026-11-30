"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { CAP, fetchMetadata, hasCanonicalBump, listCurves, spotPrice, type Curve, type TokenMetadata } from "@lean-launchpad/client";
import { TokenImage, useOffChain } from "@/components/TokenImage";
import { connection } from "@/lib/chain";
import { PROGRAM_ID } from "@/lib/config";
import { ago, sol } from "@/lib/format";

type Row = { curve: Curve; meta: TokenMetadata | null };
const PAGE = 48;

function Card({ curve, meta }: Row) {
  const off = useOffChain(meta?.uri);
  const pct = Number((curve.sold * 10000n) / CAP) / 100;
  const mcap = BigInt(Math.round(spotPrice(curve) * 1e9)); // lamports for 1B tokens
  return (
    <Link href={`/token/${curve.mint}`} className="panel card">
      <TokenImage src={off.image} />
      <div className="info">
        <div className="name">{meta?.name ?? "Unnamed"} <span className="dim">${meta?.symbol}</span></div>
        <div className="dim">mcap {sol(mcap, 2)} SOL · {ago(curve.createdAt)}</div>
        <div className="bar"><div style={{ width: `${pct}%` }} /></div>
        <div className="dim">{pct.toFixed(1)}% of the curve sold</div>
      </div>
    </Link>
  );
}

export default function Home() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string>();
  const [shown, setShown] = useState(PAGE);
  useEffect(() => {
    (async () => {
      try {
        const c = connection();
        const all = (await listCurves(c.rpc, PROGRAM_ID)).slice(0, 500);
        const ok = await Promise.all(all.map((x) => hasCanonicalBump(PROGRAM_ID, x)));
        const curves = all.filter((_, i) => ok[i]);
        const metas = await fetchMetadata(c.rpc, curves.map((x) => x.mint));
        setRows(curves.map((curve, i) => ({ curve, meta: metas[i] })));
      } catch (e) {
        setErr(e instanceof Error ? e.message : String(e));
      }
    })();
  }, []);
  return (
    <>
      <h1>Launches</h1>
      {err && <p className="error">Could not load launches: {err}</p>}
      {!rows && !err && <p className="dim">Loading…</p>}
      {rows?.length === 0 && <p className="dim">No launches yet. <Link href="/create">Create the first one.</Link></p>}
      <div className="grid">{rows?.slice(0, shown).map((r) => <Card key={r.curve.address} {...r} />)}</div>
      {rows && rows.length > shown && (
        <p style={{ textAlign: "center" }}><button className="btn" onClick={() => setShown(shown + PAGE)}>Show more</button></p>
      )}
    </>
  );
}
