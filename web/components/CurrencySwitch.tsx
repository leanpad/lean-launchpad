"use client";
import { setCurrency, useCurrency, type Currency } from "@/lib/currency";

/** SOL | USD segmented switch; the choice applies to every market cap on the page and is remembered. */
export function CurrencySwitch() {
  const { cur, usd } = useCurrency();
  return (
    <div className="cur-switch" role="radiogroup" aria-label="Show values in">
      {(["SOL", "USD"] as Currency[]).map((c) => (
        <button key={c} role="radio" aria-checked={cur === c} className={cur === c ? "on" : ""} onClick={() => setCurrency(c)}
          title={c === "USD" && usd ? `1 SOL ≈ $${usd.toFixed(2)}` : undefined}>
          {c}
        </button>
      ))}
    </div>
  );
}
