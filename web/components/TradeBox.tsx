"use client";
import { useCallback, useEffect, useState } from "react";
import type { TransactionModifyingSigner } from "@solana/kit";
import {
  buy, createAtaIdempotent, fetchTokenBalance, findAta, quoteBuy, quoteSell, sell, sendInstructions, withSlippage,
  type Curve, type CurveAccounts,
} from "@lean-launchpad/client";
import { connection } from "@/lib/chain";
import { PROGRAM_ID, explorerTx } from "@/lib/config";
import { explain } from "@/lib/errors";
import { parseSol, parseTokens, sol, toInput, tokens } from "@/lib/format";

const SLIPPAGE_BPS = 100; // 1%

export function TradeBox({ signer, curve, accounts, symbol, onTraded }: {
  signer: TransactionModifyingSigner; curve: Curve; accounts: CurveAccounts; symbol: string; onTraded: () => void;
}) {
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [amount, setAmount] = useState("");
  const [solBal, setSolBal] = useState<bigint>();
  const [tokBal, setTokBal] = useState<bigint>();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; err?: string; sig?: string }>({});

  const loadBalances = useCallback(async () => {
    const c = connection();
    const ata = await findAta(signer.address, accounts.mint);
    const [s, t] = await Promise.all([c.rpc.getBalance(signer.address, { commitment: "confirmed" }).send(), fetchTokenBalance(c.rpc, ata)]);
    setSolBal(s.value);
    setTokBal(t);
  }, [signer.address, accounts.mint]);
  useEffect(() => { loadBalances().catch(() => {}); }, [loadBalances, curve]);

  const soldOut = curve.sold >= 793_100_000_000_000n;
  const lamports = side === "buy" ? parseSol(amount) : null;
  const toks = side === "sell" ? parseTokens(amount) : null;
  const q = lamports ? quoteBuy(curve, lamports) : null;
  const payout = toks ? quoteSell(curve, toks) : null;
  const tooMuch = (side === "buy" && lamports !== null && solBal !== undefined && lamports > solBal) ||
    (side === "sell" && toks !== null && tokBal !== undefined && toks > tokBal);
  const valid = side === "buy" ? !!q && q.out > 0n && !soldOut : !!payout && payout > 0n;

  async function trade() {
    setBusy(true);
    setMsg({});
    try {
      const c = connection();
      const ata = await findAta(signer.address, accounts.mint);
      const ixs = side === "buy"
        ? [createAtaIdempotent(signer, ata, signer.address, accounts.mint), buy(PROGRAM_ID, accounts, signer, ata, lamports!, withSlippage(q!.out, SLIPPAGE_BPS))]
        : [sell(PROGRAM_ID, accounts, signer, ata, toks!, withSlippage(payout!, SLIPPAGE_BPS))];
      const r = await sendInstructions(c, signer, ixs);
      setMsg({ ok: side === "buy" ? "Bought." : "Sold.", sig: r.signature });
      setAmount("");
      onTraded();
      await loadBalances();
    } catch (e) {
      setMsg({ err: explain(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel">
      <div className="tabs">
        <button className={`btn ${side === "buy" ? "on" : ""}`} onClick={() => { setSide("buy"); setAmount(""); setMsg({}); }}>Buy</button>
        <button className={`btn ${side === "sell" ? "on" : ""}`} onClick={() => { setSide("sell"); setAmount(""); setMsg({}); }}>Sell</button>
      </div>
      <label>{side === "buy" ? "You pay (SOL)" : `You sell (${symbol})`}</label>
      <div className="row">
        <input inputMode="decimal" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value)} disabled={busy} />
        {side === "sell" && tokBal !== undefined && tokBal > 0n && (
          <button className="btn" onClick={() => setAmount(toInput(tokBal, 6))} disabled={busy}>Max</button>
        )}
      </div>
      <p className="dim">
        Balance: {side === "buy" ? (solBal === undefined ? "…" : `${sol(solBal)} SOL`) : (tokBal === undefined ? "…" : `${tokens(tokBal)} ${symbol}`)}
      </p>
      {side === "buy" && q && q.out > 0n && (
        <p>
          You get ≈ {tokens(q.out)} {symbol}
          {q.cost < lamports! && <><br /><span className="dim">Only {tokens(q.out)} are left: you pay {sol(q.cost)} SOL.</span></>}
        </p>
      )}
      {side === "sell" && payout !== null && payout > 0n && <p>You get ≈ {sol(payout, 6)} SOL</p>}
      {side === "sell" && toks !== null && toks > curve.sold && <p className="error">More than is in circulation.</p>}
      {soldOut && side === "buy" && <p className="dim">The curve is sold out. Selling still works.</p>}
      <p className="dim">Slippage limit 1%. No fees except the network&apos;s.</p>
      {tooMuch && <p className="error">More than your balance.</p>}
      {msg.err && <p className="error">{msg.err}</p>}
      {msg.ok && <p className="ok">{msg.ok} {msg.sig && <a href={explorerTx(msg.sig)} target="_blank" rel="noreferrer">View transaction</a>}</p>}
      <button className="btn primary wide" disabled={busy || !valid || tooMuch} onClick={trade}>
        {busy ? "Confirm in your wallet…" : side === "buy" ? "Buy" : "Sell"}
      </button>
    </div>
  );
}
