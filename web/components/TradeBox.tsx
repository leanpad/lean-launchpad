"use client";
// Swap-style trade box: Buy/Sell pills, a big "you pay" amount with quick picks, "you receive", details.
import { useCallback, useEffect, useState } from "react";
import type { TransactionModifyingSigner } from "@solana/kit";
import {
  CAP, buy, createAtaIdempotent, fetchTokenBalance, findAta, quoteBuy, quoteSell, sell, sendInstructions, spotPrice, withSlippage,
  type Curve, type CurveAccounts,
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

function TokenChip({ image, symbol }: { image?: string; symbol: string }) {
  return (
    <span className="tchip">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {image ? <img src={image} alt="" /> : <span className="tchip-sol" aria-hidden="true" />}
      {symbol}
    </span>
  );
}

export function TradeBox({ signer, curve, accounts, symbol, image, onTraded }: {
  signer: TransactionModifyingSigner | null; curve: Curve; accounts: CurveAccounts; symbol: string; image?: string; onTraded: () => void;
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
  useEffect(() => { loadBalances().catch(() => {}); }, [loadBalances, curve.realSol, curve.sold]);

  const soldOut = curve.sold >= CAP;
  const lamports = side === "buy" ? parseSol(amount) : null;
  const toks = side === "sell" ? parseTokens(amount) : null;
  const q = lamports ? quoteBuy(curve, lamports) : null;
  const payout = toks ? quoteSell(curve, toks) : null;
  const tooMuch = (side === "buy" && lamports !== null && solBal !== undefined && lamports > solBal) ||
    (side === "sell" && toks !== null && tokBal !== undefined && toks > tokBal);
  const valid = side === "buy" ? !!q && q.out > 0n && !soldOut : !!payout && payout > 0n && toks! <= curve.sold;

  // price impact: average price of this trade against the price right now
  const spot = spotPrice(curve) / 1e6; // lamports per base unit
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
      const ixs = side === "buy"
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
          <TokenChip symbol={side === "buy" ? "SOL" : symbol || "TOKEN"} image={side === "buy" ? undefined : image} />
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
          <TokenChip symbol={side === "buy" ? symbol || "TOKEN" : "SOL"} image={side === "buy" ? image : undefined} />
        </div>
      </div>

      <dl className="swap-details">
        <div><dt>Price impact</dt><dd className={`num${impact !== null && impact > 0.05 ? " warn" : ""}`}>{impact === null ? "–" : `${(impact * 100).toFixed(2)}%`}</dd></div>
        <div><dt>Minimum received</dt><dd className="num">{minOut}</dd></div>
        <div><dt>Fees</dt><dd>None, only the network&apos;s</dd></div>
      </dl>

      {side === "buy" && q && lamports !== null && q.cost < lamports && <p className="note small">Only {tokens(q.out)} are left on the curve: you pay {sol(q.cost)} SOL.</p>}
      {side === "sell" && toks !== null && toks > curve.sold && <p className="error small">More than is in circulation.</p>}
      {soldOut && side === "buy" && <p className="note small">The curve is sold out. Selling still works.</p>}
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
      <p className="faint small center" style={{ margin: 0 }}>Slippage limit 1%</p>
    </div>
  );
}
