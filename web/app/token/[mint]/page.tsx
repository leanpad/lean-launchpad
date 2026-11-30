"use client";
import { useParams } from "next/navigation";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { address, isAddress } from "@solana/kit";
import {
  CAP, TOTAL, fetchCurve, fetchMetadata, fetchTrades, findCurveAuthority, findCurveByMint, hasCanonicalBump, spotPrice,
  type Curve, type CurveAccounts, type TokenMetadata, type Trade,
} from "@lean-launchpad/client";
import { TokenImage, useOffChain } from "@/components/TokenImage";
import { TradeBox } from "@/components/TradeBox";
import { TradesList } from "@/components/TradesList";
import { WithSigner } from "@/components/WithSigner";
import { connection } from "@/lib/chain";
import { PROGRAM_ID, explorerAddress } from "@/lib/config";
import { ago, sol, tokens } from "@/lib/format";

// the chart library draws on a canvas: browser only
const PriceChart = dynamic(() => import("@/components/PriceChart").then((m) => m.PriceChart), {
  ssr: false,
  loading: () => <div className="panel chart"><div className="chart-box" /></div>,
});

/** The curve's trades, newest first: the last 200 at first, then only new ones whenever the curve changes. */
function useTrades(curve: Curve | null | undefined): Trade[] | null {
  const [trades, setTrades] = useState<Trade[] | null>(null);
  const busy = useRef(false);
  const latest = useRef<Trade[] | null>(null);
  useEffect(() => {
    if (!curve || busy.current) return;
    busy.current = true;
    const have = latest.current;
    fetchTrades(connection().rpc, PROGRAM_ID, curve, have?.length ? { until: have[0].signature } : { limit: 200 })
      .then((fresh) => {
        if (have && fresh.length === 0) return;
        const seen = new Set((have ?? []).map((t) => t.signature));
        const next = [...fresh.filter((t) => !seen.has(t.signature)), ...(have ?? [])];
        latest.current = next;
        setTrades(next);
      })
      .catch(() => { if (!latest.current) setTrades([]); })
      .finally(() => { busy.current = false; });
  }, [curve?.realSol, curve?.sold, curve?.address]); // eslint-disable-line react-hooks/exhaustive-deps
  return trades;
}

function price(c: Curve): string {
  const lamportsPerToken = spotPrice(c);
  return `${(lamportsPerToken / 1e9).toPrecision(3)} SOL`;
}

export default function TokenPage() {
  const params = useParams<{ mint: string }>();
  const mintStr = params.mint;
  const [curve, setCurve] = useState<Curve | null>();
  const [meta, setMeta] = useState<TokenMetadata | null>();
  const [accounts, setAccounts] = useState<CurveAccounts>();
  const off = useOffChain(meta?.uri, curve);
  const trades = useTrades(curve);

  const load = useCallback(async () => {
    if (!isAddress(mintStr)) return setCurve(null);
    const c = connection();
    // once the curve is known, read that one account: fresh (not the listing's cache) and cheap
    const cv = accounts
      ? await fetchCurve(c.rpc, PROGRAM_ID, accounts.curve)
      : await findCurveByMint(c.rpc, PROGRAM_ID, address(mintStr));
    if (!cv) return accounts ? undefined : setCurve(null);
    setCurve(cv);
    if (cv && !accounts) {
      if (!(await hasCanonicalBump(PROGRAM_ID, cv))) return setCurve(null); // not made by this app: not tradable here
      const [[auth], [md]] = await Promise.all([findCurveAuthority(PROGRAM_ID, cv.address), fetchMetadata(c.rpc, [cv.mint])]);
      setAccounts({ curve: cv.address, auth, mint: cv.mint, vault: cv.vault });
      setMeta(md);
    }
  }, [mintStr, accounts]);

  useEffect(() => {
    load().catch(() => setCurve(null));
    // every 3 s while the tab is visible (new trades then reach the chart quickly); paused in the
    // background, so an idle tab costs no RPC calls
    const t = setInterval(() => {
      if (document.visibilityState === "visible") load().catch(() => {});
    }, 3_000);
    return () => clearInterval(t);
  }, [load]);

  if (curve === undefined) return <p className="dim">Loading…</p>;
  if (curve === null) return <p className="error">No launch of this program trades that token.</p>;
  const pct = Number((curve.sold * 10000n) / CAP) / 100;
  const mcap = BigInt(Math.round(spotPrice(curve) * 1e9));
  const symbol = meta?.symbol ?? "";

  return (
    <div className="token-layout">
      <section>
        <div className="row" style={{ gap: 14 }}>
          <TokenImage src={off.image} big />
          <div style={{ minWidth: 0 }}>
            <h1 style={{ margin: 0 }}>{meta?.name ?? "…"}</h1>
            <div className="dim">${symbol} · launched {ago(curve.createdAt)}</div>
          </div>
        </div>
        {off.description && <p className="desc">{off.description}</p>}
        {trades === null ? <div className="panel chart"><div className="chart-box" /><p className="dim chart-empty">Loading trades…</p></div> : <PriceChart trades={trades} />}
        <div className="stats">
          <div className="stat"><b>{price(curve)}</b><span>price per token</span></div>
          <div className="stat"><b>{sol(mcap, 2)} SOL</b><span>market cap</span></div>
          <div className="stat"><b>{sol(curve.realSol, 3)} SOL</b><span>in the curve</span></div>
          <div className="stat"><b>{tokens(TOTAL)}</b><span>supply, fixed</span></div>
        </div>
        <div className="bar"><div style={{ width: `${pct}%` }} /></div>
        <p className="dim">{pct.toFixed(2)}% of the curve sold ({tokens(curve.sold)} of {tokens(CAP)} tokens)</p>
        <p className="dim addr">
          Mint <a href={explorerAddress(curve.mint)} target="_blank" rel="noreferrer">{curve.mint}</a><br />
          Curve <a href={explorerAddress(curve.address)} target="_blank" rel="noreferrer">{curve.address}</a>
        </p>
      </section>
      <aside>
        {accounts && (
          <WithSigner>
            {(signer) => <TradeBox signer={signer} curve={curve} accounts={accounts} symbol={symbol} onTraded={() => load()} />}
          </WithSigner>
        )}
      </aside>
      <div className="trades-wrap">{trades && <TradesList trades={trades} symbol={symbol} />}</div>
    </div>
  );
}
