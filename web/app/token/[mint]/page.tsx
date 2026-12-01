"use client";
import { useParams } from "next/navigation";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { address, isAddress } from "@solana/kit";
import {
  CAP, TOTAL, fetchCurve, fetchMetadata, fetchPool, fetchPoolTrades, fetchTrades, findCurveAuthority, findCurveByMint, findPoolForMint,
  hasCanonicalBump, mcapSol, poolMcapSol, spotPrice, type Curve, type CurveAccounts, type Pool, type TokenMetadata, type Trade,
} from "@lean-launchpad/client";
import { CopyChip } from "@/components/Bits";
import { ArrowNE } from "@/components/Icons";
import { TokenImage, useOffChain } from "@/components/TokenImage";
import { TradeBox } from "@/components/TradeBox";
import { TradesList } from "@/components/TradesList";
import { GraduatePanel, GraduatedCard } from "@/components/Graduation";
import { TokenSkeleton } from "@/components/Skeletons";
import { WithMaybeSigner } from "@/components/WithSigner";
import { connection } from "@/lib/chain";
import { PROGRAM_ID, explorerAddress } from "@/lib/config";
import { ago, tinyPrice, tokens } from "@/lib/format";
import { useCurrency, usdCompact, type Currency } from "@/lib/currency";

// the chart library draws on a canvas: browser only
const PriceChart = dynamic(() => import("@/components/PriceChart").then((m) => m.PriceChart), {
  ssr: false,
  loading: () => <div className="surface chart"><div className="chart-box" /></div>,
});

type TradeOpts = { limit?: number; until?: string; concurrency?: number };

/** Trades, newest first: the last 120 at first, then only new ones whenever `key` (the state they come
from) changes. `read` is null while there is nothing to read. */
function useTradeFeed(read: ((o: TradeOpts) => Promise<Trade[]>) | null, key: string): Trade[] | null {
  const [trades, setTrades] = useState<Trade[] | null>(null);
  const busy = useRef(false);
  const missed = useRef(false); // the state changed while a read was running: read again after it
  const latest = useRef<Trade[] | null>(null);
  const [retry, setRetry] = useState(0); // bumped to read again (after a failure, or a missed change)
  useEffect(() => {
    if (!read) return;
    if (busy.current) { missed.current = true; return; }
    busy.current = true;
    const have = latest.current;
    read(have?.length ? { until: have[0].signature, concurrency: 3 } : { limit: 120, concurrency: 3 })
      .then((fresh) => {
        if (have && fresh.length === 0) return;
        const seen = new Set((have ?? []).map((t) => t.signature));
        const next = [...fresh.filter((t) => !seen.has(t.signature)), ...(have ?? [])];
        latest.current = next;
        setTrades(next);
      })
      .catch(() => { setTimeout(() => setRetry((n) => n + 1), 3_000); })
      .finally(() => {
        busy.current = false;
        if (missed.current) { missed.current = false; setRetry((n) => n + 1); }
      });
  }, [key, retry]); // eslint-disable-line react-hooks/exhaustive-deps
  return trades;
}

/** The token's trades: on its curve, and once graduated on its pool too, newest first (the chart runs on). */
function useTrades(curve: Curve | null | undefined, pool: Pool | null | undefined): Trade[] | null {
  const onCurve = useTradeFeed(curve ? (o) => fetchTrades(connection().rpc, PROGRAM_ID, curve, o) : null,
    `${curve?.address}:${curve?.realSol}:${curve?.sold}`);
  const onPool = useTradeFeed(pool ? (o) => fetchPoolTrades(connection().rpc, pool, o) : null,
    `${pool?.address}:${pool?.resA}:${pool?.resB}`);
  if (onCurve === null) return null;
  if (!curve?.graduated) return onCurve;
  if (pool && onPool === null) return null;
  return [...(onPool ?? []), ...onCurve].sort((a, b) => b.time - a.time);
}

function price(c: Curve, pool: Pool | null | undefined, shown: Currency, usd?: number): string {
  const solPerToken = c.graduated && pool ? Number(pool.resB) / 1e9 / (Number(pool.resA) / 1e6) : spotPrice(c) / 1e9;
  return shown === "USD" && usd ? `$${tinyPrice(solPerToken * usd)}` : `${tinyPrice(solPerToken)} SOL`;
}

const SELL_OUT_SOL = 85.0; // real SOL in the curve when the cap is sold (Launchpad/Math.lean numbers)

export default function TokenPage() {
  const params = useParams<{ mint: string }>();
  const mintStr = params.mint;
  const [curve, setCurve] = useState<Curve | null>();
  const [meta, setMeta] = useState<TokenMetadata | null>();
  const [accounts, setAccounts] = useState<CurveAccounts>();
  // once graduated, the Lean AMM pool it trades on
  const [pool, setPool] = useState<Pool | null>();
  const poolAt = useRef<Pool["address"] | null>(null);
  const off = useOffChain(meta?.uri, curve);
  const trades = useTrades(curve, pool);
  const { shown, usd } = useCurrency();
  // right after a launch the create page leaves the cropped image here, until the IPFS copy loads
  const [localImg, setLocalImg] = useState<string>();
  useEffect(() => { try { setLocalImg(sessionStorage.getItem(`ll:img:${mintStr}`) ?? undefined); } catch { /* none */ } }, [mintStr]);
  const image = off.image ?? localImg;
  useEffect(() => {
    if (meta?.name) document.title = `${meta.name} ($${meta.symbol}) · leanpad`;
  }, [meta]);

  const opened = useRef(Date.now());
  const load = useCallback(async () => {
    if (!isAddress(mintStr)) return setCurve(null);
    const c = connection();
    // Once the curve is known, read that one account: fresh (not the listing's cache) and cheap. Right after
    // a launch the create page passes ?curve=, which reads at once; a program-wide search can lag a few
    // seconds behind a brand-new account.
    const hinted = !accounts ? new URLSearchParams(window.location.search).get("curve") : null;
    let cv = accounts
      ? await fetchCurve(c.rpc, PROGRAM_ID, accounts.curve)
      : hinted && isAddress(hinted)
        ? await fetchCurve(c.rpc, PROGRAM_ID, address(hinted))
        : await findCurveByMint(c.rpc, PROGRAM_ID, address(mintStr));
    if (cv && cv.mint !== mintStr) cv = null; // a curve for some other token: ignore the hint
    if (!cv && hinted && !accounts) cv = await findCurveByMint(c.rpc, PROGRAM_ID, address(mintStr));
    if (!cv) {
      if (accounts) return;
      // keep looking for a while before saying it does not exist (new launches take a moment to index)
      return setCurve(Date.now() - opened.current < 30_000 ? undefined : null);
    }
    setCurve(cv);
    if (cv.graduated) {
      const p = poolAt.current ? await fetchPool(c.rpc, poolAt.current) : await findPoolForMint(c.rpc, cv.mint);
      if (p) poolAt.current = p.address;
      setPool(p);
    }
    if (cv && !accounts) {
      if (!(await hasCanonicalBump(PROGRAM_ID, cv))) return setCurve(null); // not made by this app: not tradable here
      const [[auth], [md]] = await Promise.all([findCurveAuthority(PROGRAM_ID, cv.address), fetchMetadata(c.rpc, [cv.mint])]);
      setAccounts({ curve: cv.address, auth, mint: cv.mint, vault: cv.vault });
      setMeta(md);
    }
  }, [mintStr, accounts]);

  useEffect(() => {
    load().catch(() => {}); // a failed read is retried by the interval below
    // every 3 s while the tab is visible (new trades then reach the chart quickly); paused in the
    // background, so an idle tab costs no RPC calls
    const t = setInterval(() => {
      if (document.visibilityState === "visible") load().catch(() => {});
    }, 3_000);
    return () => clearInterval(t);
  }, [load]);

  if (curve === undefined) return <TokenSkeleton />;
  if (curve === null) return <p className="error">No launch of this program trades that token.</p>;
  const pct = Number((curve.sold * 10000n) / CAP) / 100;
  const mcap = curve.graduated && pool ? poolMcapSol(pool.resA, pool.resB) : mcapSol(curve.realSol, curve.sold);
  const change = mcap / mcapSol(0n, 0n) - 1;
  const raisedSol = Number(curve.realSol) / 1e9;
  const symbol = meta?.symbol ?? "";

  return (
    <div className="tk">
      <header className="tk-head rise">
        <div className="tk-id">
          <TokenImage src={image} seed={curve.mint} label={symbol} big />
          <div className="tk-title">
            <h1>{meta?.name ?? "…"}</h1>
            <div className="tk-tags">
              {symbol && <span className="sym-pill">${symbol}</span>}
              {curve.graduated && <span className="grad-pill">On Lean AMM</span>}
              <CopyChip value={curve.mint} label="CA" />
              <a className="icon-link" href={explorerAddress(curve.mint)} target="_blank" rel="noreferrer" title="View on Solana Explorer"><ArrowNE /></a>
              <span className="faint small">launched {ago(curve.createdAt)}</span>
            </div>
          </div>
        </div>
        <div className="tk-mcap">
          <span className="faint small">Market cap</span>
          <b className="num">{shown === "USD" && usd ? usdCompact(mcap * usd) : <>{mcap.toFixed(2)} <span>SOL</span></>}</b>
          <span className={`delta ${change >= 0 ? "up" : "down"}`}>{change >= 0 ? "+" : ""}{(change * 100).toFixed(2)}% since launch</span>
        </div>
      </header>

      <div className="tk-grid">
        <div className="tk-main">
          {trades === null ? <div className="surface chart"><div className="chart-box" /><p className="dim chart-empty">Loading trades…</p></div> : <PriceChart trades={trades} />}
          {trades && <TradesList trades={trades} symbol={symbol} />}
          <section className="surface about">
            <h3>About</h3>
            <p className="desc">{off.description || <span className="faint">No description.</span>}</p>
            <dl className="kv">
              <div><dt>Mint</dt><dd><CopyChip value={curve.mint} /></dd></div>
              <div><dt>Curve</dt><dd><CopyChip value={curve.address} /></dd></div>
              <div><dt>Supply</dt><dd className="num">{tokens(TOTAL)} fixed</dd></div>
              <div><dt>Price</dt><dd className="num">{price(curve, pool, shown, usd)}</dd></div>
            </dl>
          </section>
        </div>
        <aside className="tk-side">
          {accounts && (
            <WithMaybeSigner>
              {(signer) => (
                <>
                  {!curve.graduated && curve.sold >= CAP && <GraduatePanel signer={signer} curve={curve} onDone={() => load()} />}
                  {(!curve.graduated || pool) && (
                    <TradeBox signer={signer} curve={curve} accounts={accounts} symbol={symbol} image={image} onTraded={() => load()}
                      pool={curve.graduated ? pool : null} />
                  )}
                </>
              )}
            </WithMaybeSigner>
          )}
          {curve.graduated ? <GraduatedCard pool={pool} symbol={symbol} /> : (
          <section className="surface curve-card">
            <div className="cc-head"><span className="field-label">Bonding curve</span><b className="num">{pct.toFixed(2)}%</b></div>
            <div className="cc-bar"><div style={{ width: `${Math.max(pct, 0.6)}%` }} /></div>
            <dl className="kv tight">
              <div><dt>SOL in the curve</dt><dd className="num">{raisedSol.toFixed(3)} SOL</dd></div>
              <div><dt>Until sell-out</dt><dd className="num">≈ {Math.max(0, SELL_OUT_SOL - raisedSol).toFixed(2)} SOL</dd></div>
              <div><dt>Sold</dt><dd className="num">{tokens(curve.sold)} / {tokens(CAP)}</dd></div>
            </dl>
          </section>
          )}
        </aside>
      </div>
    </div>
  );
}
