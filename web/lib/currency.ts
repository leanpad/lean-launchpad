"use client";
// Which currency market caps are shown in (SOL or USD), remembered in localStorage and shared by every
// component on the page, plus SOL's USD price from /api/sol-price (refreshed every minute while in use).
import { useEffect, useSyncExternalStore } from "react";

export type Currency = "SOL" | "USD";
const KEY = "ll:currency";
const listeners = new Set<() => void>();
let current: Currency | null = null;
let usd: number | undefined;
let timer: ReturnType<typeof setInterval> | undefined;
let users = 0;

function read(): Currency {
  if (current) return current;
  try { current = localStorage.getItem(KEY) === "USD" ? "USD" : "SOL"; } catch { current = "SOL"; }
  return current;
}
const emit = () => listeners.forEach((l) => l());
function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function setCurrency(c: Currency) {
  current = c;
  try { localStorage.setItem(KEY, c); } catch { /* private mode: this page only */ }
  emit();
}

async function loadPrice() {
  try {
    const r = await fetch("/api/sol-price");
    const j = await r.json();
    if (typeof j?.usd === "number" && j.usd > 0) { usd = j.usd; emit(); }
  } catch { /* keep the last price */ }
}

/** The chosen currency and SOL's USD price. Until the price is known, USD falls back to SOL. */
export function useCurrency(): { cur: Currency; usd?: number; shown: Currency } {
  const cur = useSyncExternalStore(subscribe, read, () => "SOL" as Currency);
  const price = useSyncExternalStore(subscribe, () => usd, () => undefined);
  useEffect(() => {
    if (users++ === 0) { loadPrice(); timer = setInterval(loadPrice, 60_000); }
    return () => { if (--users === 0) clearInterval(timer); };
  }, []);
  return { cur, usd: price, shown: cur === "USD" && price ? "USD" : "SOL" };
}

/** A market cap (in SOL) in the shown currency: "35.91 SOL" or "$2.56K". */
export function fmtMcap(solAmount: number, shown: Currency, usdPrice?: number, digits = 2): string {
  if (shown === "USD" && usdPrice) return usdCompact(solAmount * usdPrice);
  return `${solAmount.toFixed(digits)} SOL`;
}

/** $812.40, $1,996, $12.43K, $1.20M */
export function usdCompact(v: number): string {
  if (v >= 10_000) return `$${v.toLocaleString("en-US", { notation: "compact", minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (v >= 1000) return `$${Math.round(v).toLocaleString("en-US")}`;
  return `$${v.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`;
}
