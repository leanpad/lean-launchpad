"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { LaunchCard } from "@/components/LaunchCard";
import { useLaunches } from "@/lib/useLaunches";
import { ArrowNE } from "@/components/Icons";
import { CardSkeletons } from "@/components/Skeletons";

const PAGE = 48;
type Sort = "new" | "mcap" | "progress";

export default function LaunchesPage() {
  const { rows, err } = useLaunches();
  useEffect(() => { document.title = "Launches · leanpad"; }, []);
  const [shown, setShown] = useState(PAGE);
  const [sort, setSort] = useState<Sort>("new");
  const [q, setQ] = useState("");
  // SOL behind a token: in its curve, or once graduated in its pool
  const solIn = (r: { curve: { graduated: boolean; realSol: bigint }; pool?: { resB: bigint } | null }) =>
    r.curve.graduated ? (r.pool?.resB ?? 0n) : r.curve.realSol;
  const list = useMemo(() => {
    if (!rows) return null;
    const needle = q.trim().toLowerCase();
    const f = needle
      ? rows.filter((r) => `${r.meta?.name ?? ""} ${r.meta?.symbol ?? ""} ${r.curve.mint}`.toLowerCase().includes(needle))
      : rows;
    const by = { new: (a: typeof f[0], b: typeof f[0]) => b.curve.createdAt - a.curve.createdAt,
      mcap: (a: typeof f[0], b: typeof f[0]) => Number(solIn(b) - solIn(a)),
      progress: (a: typeof f[0], b: typeof f[0]) => Number(b.curve.sold - a.curve.sold) };
    return [...f].sort(by[sort]);
  }, [rows, sort, q]);

  return (
    <section aria-labelledby="launches-title">
      <div className="page-head rise">
        <div>
          <p className="eyebrow">All launches</p>
          <h1 id="launches-title">Every token on the curve</h1>
        </div>
        <Link href="/create" className="btn cta-main">Create a token <ArrowNE /></Link>
      </div>
      <div className="toolbar rise" style={{ "--i": 1 } as React.CSSProperties}>
        <input placeholder="Search name, symbol or mint" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search launches" />
        <div className="seg" role="tablist" aria-label="Sort">
          {([["new", "Newest"], ["mcap", "Most SOL"], ["progress", "Closest to sell-out"]] as [Sort, string][]).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={sort === k} className={`chip ${sort === k ? "on" : ""}`} onClick={() => setSort(k)}>{label}</button>
          ))}
        </div>
      </div>
      {err && <p className="error">Could not load launches: {err}</p>}
      {!list && !err && <CardSkeletons />}
      {list?.length === 0 && <p className="dim">{q ? "No launch matches that." : <>No launches yet. <Link href="/create">Create the first one.</Link></>}</p>}
      <div className="grid">{list?.slice(0, shown).map((r, i) => <LaunchCard key={r.curve.address} {...r} i={i} />)}</div>
      {list && list.length > shown && (
        <p style={{ textAlign: "center", marginTop: 20 }}><button className="btn" onClick={() => setShown(shown + PAGE)}>Show more</button></p>
      )}
    </section>
  );
}
