import { SimulationError } from "@lean-launchpad/client";

/** A short message for a failed action. Simulation logs go to the console for debugging. */
export function explain(e: unknown): string {
  if (e instanceof SimulationError) {
    console.warn(e.logs.join("\n"));
    const m = e.message;
    if (m.includes("InsufficientFundsForRent") || m.includes("\"InsufficientFunds\"") && m.includes("0,")) return "Not enough SOL in your wallet.";
    if (m.includes("InvalidArgument")) return "The price moved past your slippage, or the amount is too small. Try again.";
    if (m.includes("InsufficientFunds")) return "Not enough balance for this trade.";
    if (m.includes("AccountNotFound")) return "Your wallet has no SOL on this network yet.";
    return "The transaction would fail: " + m.replace("simulation failed: ", "");
  }
  const msg = e instanceof Error ? e.message : String(e);
  if (/reject|denied|cancel/i.test(msg)) return "You cancelled in your wallet.";
  return msg.length > 200 ? msg.slice(0, 200) + "…" : msg;
}
