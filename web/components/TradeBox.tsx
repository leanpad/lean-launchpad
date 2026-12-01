"use client";
import { hues } from "./TokenImage";
// Swap-style trade box: Buy/Sell pills, a big "you pay" amount with quick picks, "you receive", details.
// Trades on the curve, or, once the token has graduated, on its Lean AMM pool (`pool`).
import { useCallback, useEffect, useState } from "react";
import type { TransactionModifyingSigner } from "@solana/kit";
import {
  CAP, ammTradeInstructions, buy, createAtaIdempotent, fetchTokenBalance, findAta, quoteAmm, quoteBuy, quoteSell, sell, sendInstructions,
  spotPrice, withSlippage, type Curve, type CurveAccounts, type Pool,
} from "@lean-launchpad/client";
import { ArrowNE } from "./Icons";
import { WalletButton } from "./WalletButton";
import { connection } from "@/lib/chain";
import { PROGRAM_ID, explorerTx } from "@/lib/config";
import { explain } from "@/lib/errors";
import { parseSol, parseTokens, sol, toInput, tokens } from "@/lib/format";

const SLIPPAGE_BPS = 100; // 1%
const BUY_PICKS = ["0.1", "0.5", "1", "5"];
const SELL_PICKS = [25, 50, 75, 100];

/** The Solana mark (from Solana's brand assets), on a dark disc. */
function SolMark() {
  return (
    <span className="tchip-sol" aria-hidden="true">
      <svg viewBox="0 0 101 88" width="13" height="12">
        <defs>
          <linearGradient id="sol-grad" x1="8.5" y1="90" x2="89" y2="-3" gradientUnits="userSpaceOnUse">
            <stop offset="0.08" stopColor="#9945FF" /><stop offset="0.3" stopColor="#8752F3" /><stop offset="0.5" stopColor="#5497D5" />
            <stop offset="0.6" stopColor="#43B4CA" /><stop offset="0.72" stopColor="#28E0B9" /><stop offset="0.97" stopColor="#19FB9B" />
          </linearGradient>
        </defs>
        <path fill="url(#sol-grad)" d="M100.48 69.3817L83.8068 86.8015C83.4444 87.1799 83.0058 87.4816 82.5185 87.6878C82.0312 87.894 81.5055 88.0003 80.9743 88H1.93563C1.55849 88 1.18957 87.8926 0.874202 87.6912C0.558829 87.4897 0.31074 87.2029 0.160416 86.8659C0.0100923 86.529 -0.0359181 86.1566 0.0280382 85.7945C0.0919944 85.4324 0.263131 85.0964 0.520422 84.8278L17.2061 67.408C17.5676 67.0306 18.0047 66.7295 18.4904 66.5234C18.9762 66.3172 19.5002 66.2104 20.0301 66.2095H99.0644C99.4415 66.2095 99.8104 66.3169 100.126 66.5183C100.441 66.7198 100.689 67.0067 100.84 67.3436C100.99 67.6806 101.036 68.0529 100.972 68.415C100.908 68.7771 100.737 69.1131 100.48 69.3817ZM83.8068 34.3032C83.4444 33.9248 83.0058 33.6231 82.5185 33.4169C82.0312 33.2108 81.5055 33.1045 80.9743 33.1048H1.93563C1.55849 33.1048 1.18957 33.2121 0.874202 33.4136C0.558829 33.6151 0.31074 33.9019 0.160416 34.2388C0.0100923 34.5758 -0.0359181 34.9482 0.0280382 35.3103C0.0919944 35.6723 0.263131 36.0083 0.520422 36.277L17.2061 53.6968C17.5676 54.0742 18.0047 54.3752 18.4904 54.5814C18.9762 54.7875 19.5002 54.8944 20.0301 54.8952H99.0644C99.4415 54.8952 99.8104 54.7879 100.126 54.5864C100.441 54.3849 100.689 54.0981 100.84 53.7612C100.99 53.4242 101.036 53.0518 100.972 52.6897C100.908 52.3277 100.737 51.9917 100.48 51.723L83.8068 34.3032ZM1.93563 21.7905H80.9743C81.5055 21.7907 82.0312 21.6845 82.5185 21.4783C83.0058 21.2721 83.4444 20.9704 83.8068 20.592L100.48 3.17219C100.737 2.90357 100.908 2.56758 100.972 2.2055C101.036 1.84342 100.99 1.47103 100.84 1.13408C100.689 0.79713 100.441 0.510296 100.126 0.308823C99.8104 0.107349 99.4415 1.24074e-05 99.0644 0L20.0301 0C19.5002 0.000878397 18.9762 0.107699 18.4904 0.313848C18.0047 0.519998 17.5676 0.821087 17.2061 1.19848L0.524723 18.6183C0.267681 18.8866 0.0966198 19.2223 0.0325185 19.5839C-0.0315829 19.9456 0.0140624 20.3177 0.163856 20.6545C0.31365 20.9913 0.561081 21.2781 0.875804 21.4799C1.19053 21.6817 1.55886 21.7896 1.93563 21.7905Z" />
      </svg>
    </span>
  );
}

/** SOL gets the Solana mark; a token its image, or its letter tile (as elsewhere) while there is none. */
function TokenChip({ image, symbol, seed }: { image?: string; symbol: string; seed?: string }) {
  const [a, b] = hues(seed ?? symbol);
  return (
    <span className="tchip">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {image ? <img src={image} alt="" /> : !seed ? <SolMark /> : (
        <span className="tchip-gen" aria-hidden="true" style={{ background: `radial-gradient(120% 120% at 20% 10%, hsl(${a} 85% 62%), hsl(${b} 70% 30%) 70%, hsl(${b} 60% 14%))` }}>
          {symbol.slice(0, 1).toUpperCase()}
        </span>
      )}
      {symbol}
    </span>
  );
}

export function TradeBox({ signer, curve, accounts, symbol, image, onTraded, pool }: {
  signer: TransactionModifyingSigner | null; curve: Curve; accounts: CurveAccounts; symbol: string; image?: string; onTraded: () => void;
  pool?: Pool | null;
}) {
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [amount, setAmount] = useState("");
  const [solBal, setSolBal] = useState<bigint>();
  const [tokBal, setTokBal] = useState<bigint>();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; err?: string; sig?: string }>({});

  // Keyed on the wallet's address and the curve's numbers, not on objects: the wallet hook can hand back
  // a new signer object on any render, which would otherwise refetch balances on every render.
  const owner = signer?.address;
  const loadBalances = useCallback(async () => {
    if (!owner) return;
    const c = connection();
    const ata = await findAta(owner, accounts.mint);
    const [s, t] = await Promise.all([c.rpc.getBalance(owner, { commitment: "confirmed" }).send(), fetchTokenBalance(c.rpc, ata)]);
    setSolBal(s.value);
    setTokBal(t);
  }, [owner, accounts.mint]);
  useEffect(() => { loadBalances().catch(() => {}); }, [loadBalances, curve.realSol, curve.sold, pool?.resA, pool?.resB]);

  const soldOut = !pool && curve.sold >= CAP;
  const lamports = side === "buy" ? parseSol(amount) : null;
  const toks = side === "sell" ? parseTokens(amount) : null;
  // on the pool: Lean AMM's own formula on its reserves (A the token, B the SOL)
  const q = lamports ? (pool ? { cost: lamports, out: quoteAmm(pool.resB, pool.resA, lamports, pool.fee) } : quoteBuy(curve, lamports)) : null;
  const payout = toks ? (pool ? quoteAmm(pool.resA, pool.resB, toks, pool.fee) : quoteSell(curve, toks)) : null;
  const tooMuch = (side === "buy" && lamports !== null && solBal !== undefined && lamports > solBal) ||
    (side === "sell" && toks !== null && tokBal !== undefined && toks > tokBal);
  const valid = side === "buy" ? !!q && q.out > 0n && !soldOut : !!payout && payout > 0n && (!!pool || toks! <= curve.sold);

  // price impact: average price of this trade against the price right now
  const spot = pool ? Number(pool.resB) / Number(pool.resA) : spotPrice(curve) / 1e6; // lamports per base unit
  const impact = side === "buy" && q && q.out > 0n ? (Number(q.cost) / Number(q.out)) / spot - 1
    : side === "sell" && payout && toks ? 1 - (Number(payout) / Number(toks)) / spot : null;
  const sym = symbol ? `$${symbol}` : "tokens";
  const receive = side === "buy" ? (q && q.out > 0n ? tokens(q.out) : "0") : (payout ? sol(payout, 6) : "0");
  const minOut = side === "buy" ? (q ? `${tokens(withSlippage(q.out, SLIPPAGE_BPS))} ${sym}` : "–") : (payout ? `${sol(withSlippage(payout, SLIPPAGE_BPS), 6)} SOL` : "–");

  function pick(v: string | number) {
    setMsg({});
    if (side === "buy") setAmount(String(v));
    else if (tokBal !== undefined) setAmount(toInput((tokBal * BigInt(v as number)) / 100n, 6));
  }

  async function trade() {
    if (!signer) return;
    setBusy(true);
    setMsg({});
    try {
      const c = connection();
      const ata = await findAta(signer.address, accounts.mint);
      const ixs = pool
        ? await ammTradeInstructions(signer, pool, side === "buy", side === "buy" ? lamports! : toks!,
            withSlippage(side === "buy" ? q!.out : payout!, SLIPPAGE_BPS))
        : side === "buy"
          ? [createAtaIdempotent(signer, ata, signer.address, accounts.mint), buy(PROGRAM_ID, accounts, signer, ata, lamports!, withSlippage(q!.out, SLIPPAGE_BPS))]
          : [sell(PROGRAM_ID, accounts, signer, ata, toks!, withSlippage(payout!, SLIPPAGE_BPS))];
      const r = await sendInstructions(c, signer, ixs);
      setMsg({ ok: side === "buy" ? `Bought ${receive} ${sym}` : `Sold for ${receive} SOL`, sig: r.signature });
      setAmount("");
      onTraded();
      await loadBalances();
    } catch (e) {
      setMsg({ err: explain(e) });
    } finally {
      setBusy(false);
    }
  }

  const balance = side === "buy"
    ? (solBal === undefined ? null : `${sol(solBal)} SOL`)
    : (tokBal === undefined ? null : `${tokens(tokBal)} ${sym}`);

  return (
    <div className={`swap surface side-${side}`}>
      <div className="pill-tabs" role="tablist">
        {(["buy", "sell"] as const).map((s) => (
          <button key={s} role="tab" aria-selected={side === s} className={side === s ? "on" : ""}
            onClick={() => { setSide(s); setAmount(""); setMsg({}); }}>{s === "buy" ? "Buy" : "Sell"}</button>
        ))}
      </div>

      <div className="swap-field">
        <div className="swap-row"><span className="faint small">You pay</span>{signer && balance && <span className="faint small">Balance {balance}</span>}</div>
        <div className="swap-row">
          <input className="swap-amount" inputMode="decimal" placeholder="0" value={amount} aria-label={side === "buy" ? "SOL to pay" : `${sym} to sell`}
            onChange={(e) => { setAmount(e.target.value); setMsg({}); }} disabled={busy} />
          <TokenChip symbol={side === "buy" ? "SOL" : symbol || "TOKEN"} image={side === "buy" ? undefined : image} seed={side === "buy" ? undefined : accounts.mint} />
        </div>
        <div className="picks">
          {side === "buy"
            ? BUY_PICKS.map((p) => <button key={p} type="button" onClick={() => pick(p)} disabled={busy}>{p}</button>)
            : SELL_PICKS.map((p) => <button key={p} type="button" onClick={() => pick(p)} disabled={busy || !tokBal}>{p === 100 ? "Max" : `${p}%`}</button>)}
        </div>
      </div>

      <div className="swap-arrow" aria-hidden="true"><svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.3"><path d="M6 2.5v7M3 6.5l3 3 3-3" strokeLinecap="round" strokeLinejoin="round" /></svg></div>

      <div className="swap-field receive">
        <div className="swap-row"><span className="faint small">You receive</span></div>
        <div className="swap-row">
          <span className={`swap-amount out${receive === "0" ? " zero" : ""}`}>{receive}</span>
          <TokenChip symbol={side === "buy" ? symbol || "TOKEN" : "SOL"} image={side === "buy" ? image : undefined} seed={side === "buy" ? accounts.mint : undefined} />
        </div>
      </div>

      <dl className="swap-details">
        <div><dt>Price impact</dt><dd className={`num${impact !== null && impact > 0.05 ? " warn" : ""}`}>{impact === null ? "–" : `${(impact * 100).toFixed(2)}%`}</dd></div>
        <div><dt>Minimum received</dt><dd className="num">{minOut}</dd></div>
        <div><dt>Fees</dt><dd>{pool && pool.fee > 0 ? `${pool.fee / 100}% to the pool` : <>None, only the network&apos;s</>}</dd></div>
      </dl>

      {!pool && side === "buy" && q && lamports !== null && q.cost < lamports && <p className="note small">Only {tokens(q.out)} are left on the curve: you pay {sol(q.cost)} SOL.</p>}
      {!pool && side === "sell" && toks !== null && toks > curve.sold && <p className="error small">More than is in circulation.</p>}
      {soldOut && side === "buy" && <p className="note small">The curve is sold out: once it graduates, buying continues on Lean AMM. Selling still works.</p>}
      {tooMuch && <p className="error small">More than your balance.</p>}
      {msg.err && <p className="error small">{msg.err}</p>}
      {msg.ok && <p className="ok small">{msg.ok} {msg.sig && <a href={explorerTx(msg.sig)} target="_blank" rel="noreferrer">View</a>}</p>}

      {signer ? (
        <button className={`btn cta-main xl${side === "sell" ? " sell" : ""}`} disabled={busy || !valid || tooMuch} onClick={trade}>
          {busy ? "Confirm in your wallet…" : <>{side === "buy" ? "Buy" : "Sell"} {sym} <ArrowNE /></>}
        </button>
      ) : (
        <div className="connect-inline"><span className="dim small">Connect a wallet to trade</span><WalletButton size="lg" /></div>
      )}
      <p className="faint small center" style={{ margin: 0 }}>{pool ? "On Lean AMM · " : ""}Slippage limit 1%</p>
    </div>
  );
}
