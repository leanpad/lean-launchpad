"use client";
// Market-cap candlesticks (in SOL) with SOL volume under them, from the curve's on-chain trades.
import { useEffect, useMemo, useRef, useState } from "react";
import {
  CandlestickSeries, ColorType, HistogramSeries, createChart,
  type IChartApi, type ISeriesApi, type UTCTimestamp,
} from "lightweight-charts";
import { toCandles, type Trade } from "@lean-launchpad/client";

const INTERVALS = [
  { label: "1s", s: 1 },
  { label: "15s", s: 15 },
  { label: "1m", s: 60 },
  { label: "5m", s: 300 },
  { label: "15m", s: 900 },
  { label: "1h", s: 3600 },
];

const fmt = (v: number) =>
  v >= 1000 ? `${(v / 1000).toFixed(2)}K` : v >= 100 ? v.toFixed(1) : v >= 1 ? v.toFixed(2) : v.toPrecision(3);

export function PriceChart({ trades }: { trades: Trade[] }) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const candles = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volume = useRef<ISeriesApi<"Histogram"> | null>(null);
  const [interval, setIntervalS] = useState(300);
  const data = useMemo(() => toCandles(trades, interval), [trades, interval]);

  useEffect(() => {
    if (!box.current) return;
    const c = createChart(box.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#9096a3", attributionLogo: false },
      grid: { vertLines: { color: "#1d2027" }, horzLines: { color: "#1d2027" } },
      rightPriceScale: { borderColor: "#262931" },
      timeScale: { borderColor: "#262931", timeVisible: true, secondsVisible: false },
      crosshair: { mode: 0 },
      // on phones a vertical swipe over the chart scrolls the page; horizontal drags pan the chart
      handleScroll: { vertTouchDrag: false },
    });
    candles.current = c.addSeries(CandlestickSeries, {
      upColor: "#7cf3a0", downColor: "#ff6b6b", borderVisible: false,
      wickUpColor: "#7cf3a0", wickDownColor: "#ff6b6b",
      priceFormat: { type: "custom", formatter: fmt, minMove: 0.0001 },
    });
    volume.current = c.addSeries(HistogramSeries, { priceScaleId: "", priceFormat: { type: "volume" }, color: "#3a3f4b", lastValueVisible: false, priceLineVisible: false });
    volume.current.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    chart.current = c;
    return () => {
      c.remove();
      chart.current = null;
    };
  }, []);

  useEffect(() => {
    chart.current?.timeScale().applyOptions({ secondsVisible: interval < 60 });
  }, [interval]);

  useEffect(() => {
    if (!candles.current || !volume.current) return;
    candles.current.setData(data.map((k) => ({ time: k.time as UTCTimestamp, open: k.open, high: k.high, low: k.low, close: k.close })));
    volume.current.setData(data.map((k) => ({
      time: k.time as UTCTimestamp, value: k.volume, color: k.close >= k.open ? "#7cf3a055" : "#ff6b6b55",
    })));
    // like trading sites: never stretch a few candles across the whole width
    const n = data.length;
    if (n > 0) chart.current?.timeScale().setVisibleLogicalRange({ from: Math.min(0, n - 60), to: n + 2 });
  }, [data]);

  return (
    <div className="panel chart">
      <div className="row chart-head">
        <span className="dim">Market cap (SOL)</span>
        <div className="row" style={{ marginLeft: "auto", gap: 4 }}>
          {INTERVALS.map((i) => (
            <button key={i.s} className={`chip ${interval === i.s ? "on" : ""}`} onClick={() => setIntervalS(i.s)}>{i.label}</button>
          ))}
        </div>
      </div>
      <div ref={box} className="chart-box" />
      {trades.length === 0 && <p className="dim chart-empty">No trades yet.</p>}
    </div>
  );
}
