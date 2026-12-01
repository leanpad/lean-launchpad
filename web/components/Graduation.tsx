"use client";
// A sold-out curve's graduation (anyone may send it) and, after, the pool its liquidity went to.
import { useState } from "react";
import type { TransactionModifyingSigner } from "@solana/kit";
import { buildGraduation, sendInstructions, type Curve, type Pool } from "@lean-launchpad/client";
import { ArrowNE } from "./Icons";
import { WalletButton } from "./WalletButton";
import { CopyChip } from "./Bits";
import { connection } from "@/lib/chain";
import { PROGRAM_ID, explorerAddress, explorerTx } from "@/lib/config";
import { explain } from "@/lib/errors";
import { tokens } from "@/lib/format";

const AMM_SITE = "https://amm.leanclient.app";

export function GraduatePanel({ signer, curve, onDone }: { signer: TransactionModifyingSigner | null; curve: Curve; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; err?: string; sig?: string }>({});

  async function graduate() {
    if (!signer) return;
    setBusy(true);
    setMsg({});
    try {
      const c = connection();
      const g = await buildGraduation(c.rpc, PROGRAM_ID, curve, signer);
      const r = await sendInstructions(c, signer, g.instructions);
      setMsg({ ok: "Graduated: it now trades on Lean AMM.", sig: r.signature });
      onDone();
    } catch (e) {
      setMsg({ err: explain(e) });
    } finally {
      setBusy(false);
    }
  }

  const solIn = (Number(curve.realSol) / 1e9).toFixed(2);
  return (
    <section className="surface grad-panel">
      <div className="grad-badge"><span className="pulse" aria-hidden="true" />Sold out</div>
      <h3>Ready to graduate</h3>
      <p className="dim small">
        Every token on the curve is sold. One transaction moves its {solIn} SOL and the remaining tokens into a
        0%-fee Lean AMM pool at the curve&apos;s last price, and burns every LP token, so the liquidity stays in
        the pool for good. Anyone can send it; it costs about 0.0125 SOL of account rent.
      </p>
      {msg.err && <p className="error small">{msg.err}</p>}
      {msg.ok && <p className="ok small">{msg.ok} {msg.sig && <a href={explorerTx(msg.sig)} target="_blank" rel="noreferrer">View</a>}</p>}
      {signer ? (
        <button className="btn cta-main xl" disabled={busy} onClick={graduate}>
          {busy ? "Confirm in your wallet…" : <>Graduate to Lean AMM <ArrowNE /></>}
        </button>
      ) : (
        <div className="connect-inline"><span className="dim small">Connect a wallet to graduate it</span><WalletButton size="lg" /></div>
      )}
    </section>
  );
}

export function GraduatedCard({ pool, symbol }: { pool: Pool | null | undefined; symbol: string }) {
  return (
    <section className="surface curve-card graduated">
      <div className="cc-head"><span className="field-label">Graduated</span><b className="grad-pill">Lean AMM</b></div>
      <p className="dim small" style={{ margin: "4px 0 12px" }}>
        The curve sold out and its liquidity moved to a Lean AMM pool. Every LP token was burnt: nobody can take
        the liquidity out.
      </p>
      {pool ? (
        <dl className="kv tight">
          <div><dt>SOL in the pool</dt><dd className="num">{(Number(pool.resB) / 1e9).toFixed(3)} SOL</dd></div>
          <div><dt>${symbol || "tokens"} in the pool</dt><dd className="num">{tokens(pool.resA)}</dd></div>
          <div><dt>Pool fee</dt><dd className="num">{pool.fee === 0 ? "0%" : `${pool.fee / 100}%`}</dd></div>
          <div><dt>Pool</dt><dd className="row" style={{ gap: 6 }}>
            <CopyChip value={pool.address} />
            <a className="icon-link" href={explorerAddress(pool.address)} target="_blank" rel="noreferrer" title="View on Solana Explorer"><ArrowNE /></a>
          </dd></div>
        </dl>
      ) : (
        <p className="faint small">Reading the pool…</p>
      )}
      <a className="textlink small" href={AMM_SITE} target="_blank" rel="noreferrer">Lean AMM <ArrowNE /></a>
    </section>
  );
}
