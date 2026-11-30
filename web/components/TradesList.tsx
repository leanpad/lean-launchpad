"use client";
import type { Trade } from "@lean-launchpad/client";
import { Avatar } from "./Bits";
import { explorerTx } from "@/lib/config";
import { ago, short, sol, tokens } from "@/lib/format";
import { useCurrency, usdCompact } from "@/lib/currency";

export function TradesList({ trades, symbol }: { trades: Trade[]; symbol: string }) {
  const { shown, usd } = useCurrency();
  const mcap = (v: number) => (shown === "USD" && usd ? usdCompact(v * usd) : v.toFixed(1));
  return (
    <section className="surface trades">
      <div className="trades-head"><h3>Trades</h3><span className="faint small">{trades.length ? `${Math.min(trades.length, 50)} most recent` : ""}</span></div>
      {trades.length === 0 ? <p className="faint small" style={{ padding: "4px 18px 18px", margin: 0 }}>No trades yet.</p> : (
        <table>
          <thead>
            <tr><th>Trader</th><th>Side</th><th className="r">SOL</th><th className="r">{symbol ? `$${symbol}` : "Tokens"}</th><th className="r">Mcap{shown === "USD" ? "" : " (SOL)"}</th><th className="r">Time</th></tr>
          </thead>
          <tbody>
            {trades.slice(0, 50).map((t) => (
              <tr key={t.signature}>
                <td><span className="who"><Avatar address={t.trader} />{short(t.trader)}</span></td>
                <td><span className={`side-pill ${t.side}`}>{t.side === "buy" ? "Buy" : "Sell"}</span></td>
                <td className="r num">{sol(t.sol, 4)}</td>
                <td className="r num">{tokens(t.tokens)}</td>
                <td className="r num dim">{mcap(t.mcapAfter)}</td>
                <td className="r"><a href={explorerTx(t.signature)} target="_blank" rel="noreferrer" className="faint">{ago(t.time)}</a></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
