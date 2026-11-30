"use client";
import type { Trade } from "@lean-launchpad/client";
import { explorerTx } from "@/lib/config";
import { ago, short, sol, tokens } from "@/lib/format";

export function TradesList({ trades, symbol }: { trades: Trade[]; symbol: string }) {
  if (trades.length === 0) return null;
  return (
    <div className="panel trades">
      <h3>Trades</h3>
      <table>
        <thead>
          <tr><th>Account</th><th>Type</th><th>SOL</th><th>{symbol}</th><th>Time</th></tr>
        </thead>
        <tbody>
          {trades.slice(0, 50).map((t) => (
            <tr key={t.signature}>
              <td className="addr">{short(t.trader)}</td>
              <td className={t.side === "buy" ? "ok" : "error"}>{t.side === "buy" ? "Buy" : "Sell"}</td>
              <td>{sol(t.sol, 4)}</td>
              <td>{tokens(t.tokens)}</td>
              <td><a href={explorerTx(t.signature)} target="_blank" rel="noreferrer" className="dim">{ago(t.time)}</a></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
