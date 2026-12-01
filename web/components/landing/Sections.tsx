"use client";
// The landing page's sections below the hero. Every number shown comes from the program's own formulas
// (Launchpad/Math.lean) or from the chain; nothing is a placeholder.
import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { LaunchCard } from "@/components/LaunchCard";
import { ProgramStatus } from "@/components/ProgramStatus";
import { Reveal } from "@/components/Reveal";
import { ArrowNE } from "@/components/Icons";
import { useLaunches } from "@/lib/useLaunches";

const REPO = "https://github.com/leanpad/lean-launchpad";

/* ------------------------------------------------------------------ live launches strip */
export function LiveStrip() {
  const { rows } = useLaunches(24);
  if (!rows || rows.length === 0) return null;
  const loop = rows.length >= 4; // a marquee needs enough cards to wrap round
  const items = loop ? [...rows, ...rows] : rows;
  return (
    <section className="live" aria-labelledby="live-title">
      <div className="wrap section-row">
        <h2 id="live-title" className="eyebrow"><span className="pulse" aria-hidden="true" />Live on the curve</h2>
        <Link href="/launches" className="textlink">All launches <ArrowNE /></Link>
      </div>
      <div className={`marquee${loop ? " loop" : ""}`} style={{ "--n": rows.length } as React.CSSProperties}>
        <div className="marquee-track">
          {items.map((r, i) => (
            <div className="marquee-item" key={`${r.curve.address}-${i}`} aria-hidden={i >= rows.length || undefined}>
              <LaunchCard {...r} compact />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ how it works */
const STEPS = [
  { n: "01", t: "Create", d: "Name, symbol, image. One transaction makes the mint, writes the metadata, locks the whole supply in the curve and drops every authority." },
  { n: "02", t: "Trade on the curve", d: "Buy with SOL, sell back for SOL. The price follows a constant-product curve with 30 SOL of virtual liquidity, so the first buyer pays a fair price." },
  { n: "03", t: "Graduate to Lean AMM", d: "Every token bought can be sold back, and the curve always holds the SOL to pay for it: a theorem, not a promise. At sell-out its 85 SOL and the rest of the supply open a Lean AMM pool, with every LP token burnt." },
];
export function Steps() {
  return (
    <section className="section" aria-labelledby="how-title">
      <div className="wrap">
        <Reveal className="section-head2">
          <p className="eyebrow">How it works</p>
          <h2 id="how-title">Three steps, no admin in any of them</h2>
        </Reveal>
        <Reveal className="steps3">
          <span className="steps3-line" aria-hidden="true" />
          {STEPS.map((s, i) => (
            <div className="step" key={s.n} style={{ "--k": i } as React.CSSProperties}>
              <span className="step-node" aria-hidden="true" />
              <span className="step-n">{s.n}</span>
              <h3>{s.t}</h3>
              <p>{s.d}</p>
            </div>
          ))}
        </Reveal>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ the curve, drawn from the real formula */
const V0 = 30; // SOL, virtual
const T0 = 1_073_000_000; // tokens, virtual
const CAP = 793_100_000; // tokens sold at most
// On the ideal curve (no rounding): (V0 + R)(T0 − S) = V0·T0
const raised = (s: number) => (V0 * T0) / (T0 - s) - V0;
const mcap = (s: number) => ((V0 * T0) / (T0 - s) ** 2) * 1e9;

export function CurveSection() {
  const W = 640, H = 300, PAD = 8;
  const top = mcap(CAP) * 1.06;
  const x = (s: number) => PAD + (s / CAP) * (W - 2 * PAD);
  const y = (v: number) => H - PAD - (v / top) * (H - 2 * PAD);
  const path = useMemo(() => {
    let d = "";
    for (let i = 0; i <= 120; i++) { const s = (CAP * i) / 120; d += `${i ? "L" : "M"}${x(s).toFixed(1)} ${y(mcap(s)).toFixed(1)}`; }
    return d;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [hover, setHover] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const s = hover ?? CAP * 0.62;
  const move = (e: React.PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, ((e.clientX - r.left) / r.width * W - PAD) / (W - 2 * PAD)));
    setHover(f * CAP);
  };
  return (
    <section className="section" aria-labelledby="curve-title">
      <div className="wrap split">
        <Reveal className="split-text">
          <p className="eyebrow">The curve</p>
          <h2 id="curve-title">Price rises with every buy, falls with every sell</h2>
          <p className="dim">
            A constant product on virtual reserves of 30 SOL and 1,073,000,000 tokens. 793,100,000 tokens are sold at
            most; buying all of them raises about 85 SOL. Then the curve graduates: that SOL and the other 206,900,000 tokens open a 0%-fee Lean AMM pool at the curve's last price, and every LP token is burnt.
          </p>
          <dl className="readout" aria-live="polite">
            <div><dt>Sold</dt><dd className="num">{(s / 1e6).toFixed(1)}M · {((s / CAP) * 100).toFixed(1)}%</dd></div>
            <div><dt>Market cap</dt><dd className="num">{mcap(s).toFixed(1)} SOL</dd></div>
            <div><dt>SOL in the curve</dt><dd className="num">{raised(s).toFixed(2)} SOL</dd></div>
          </dl>
        </Reveal>
        <Reveal className="panel curve-panel" delay={120}>
          <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className="curve-svg" onPointerMove={move} onPointerLeave={() => setHover(null)}
            role="img" aria-label="Market cap against tokens sold, from 28 SOL at launch to about 411 SOL at sell-out">
            <defs>
              <linearGradient id="cv-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#4d8dff" stopOpacity="0.28" />
                <stop offset="1" stopColor="#4d8dff" stopOpacity="0" />
              </linearGradient>
              <linearGradient id="cv-stroke" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0" stopColor="#2563ff" /><stop offset="0.7" stopColor="#4d8dff" /><stop offset="1" stopColor="#cfe0ff" />
              </linearGradient>
            </defs>
            {[0.25, 0.5, 0.75].map((f) => <line key={f} x1={PAD} x2={W - PAD} y1={H * f} y2={H * f} className="cv-grid" />)}
            <path d={`${path}L${x(CAP)} ${H - PAD}L${x(0)} ${H - PAD}Z`} fill="url(#cv-fill)" className="cv-area" />
            <path d={path} fill="none" stroke="url(#cv-stroke)" strokeWidth="2" className="cv-line" pathLength={1} />
            <line x1={x(s)} x2={x(s)} y1={PAD} y2={H - PAD} className="cv-cursor" />
            <rect x={x(s) - 3} y={y(mcap(s)) - 3} width="6" height="6" className="cv-dot" />
          </svg>
          <div className="curve-axis"><span>Launch · 28 SOL mcap</span><span>85 SOL raised → Lean AMM</span></div>
        </Reveal>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ the proof */
const LEAN = [
  ["c", "/-- Sells are always payable: selling back any t of the S tokens sold"],
  ["c", "    pays no more than the real SOL R the curve holds. -/"],
  ["k", "theorem sell_payable (R S t : Nat) (h : Inv R S) (ht : t ≤ S) :"],
  ["k", "    sellOut R S t ≤ R := by"],
  ["p", "  obtain ⟨hS, hk⟩ := h"],
  ["p", "  …"],
] as const;
export function ProofSection() {
  return (
    <section className="section" aria-labelledby="proof-title">
      <div className="wrap split reverse">
        <Reveal className="panel code-panel" delay={80}>
          <div className="code-head"><span className="faint">Launchpad/Math.lean</span><span className="tag-ok">checked by Lean</span></div>
          <pre className="code"><code>
            {LEAN.map(([k, l], i) => <span key={i} className={`ln ${k}`} style={{ "--k": i } as React.CSSProperties}>{l}{"\n"}</span>)}
          </code></pre>
        </Reveal>
        <Reveal className="split-text">
          <p className="eyebrow">Proven in Lean</p>
          <h2 id="proof-title">The guarantee is in the program, and the program is proven</h2>
          <ul className="ticks">
            <li>Every buy and sell keeps the curve&apos;s invariant.</li>
            <li>Any sell of tokens that were bought is paid from the SOL the curve holds.</li>
            <li>The code the program runs computes exactly these formulas, on 64-bit words.</li>
          </ul>
          <a className="textlink" href={`${REPO}/blob/main/Launchpad/Math.lean`} target="_blank" rel="noreferrer">Read the proofs <ArrowNE /></a>
        </Reveal>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ what nobody can do */
export function Guarantees() {
  const items = [
    { k: "1,000,000,000", t: "Fixed supply", d: "Minted once into the curve. The mint has no authority left." },
    { k: "0", t: "Mint or freeze", d: "Nobody, the creator included, can mint more or freeze anyone's tokens." },
    { k: "0%", t: "Fees", d: "Only the network's. No fee on the curve, none on the pool it graduates to, and no withdrawal." },
    { k: "Live", t: "Program status", d: "Read from the chain right now:", live: true },
  ];
  return (
    <section className="section" aria-labelledby="g-title">
      <div className="wrap">
        <Reveal className="section-head2">
          <p className="eyebrow">After launch</p>
          <h2 id="g-title">What nobody can do</h2>
        </Reveal>
        <Reveal className="gcells edge">
          {items.map((it, i) => (
            <div className="gcell" key={it.t} style={{ "--k": i } as React.CSSProperties}>
              <span className="gk num">{it.k}</span>
              <h3>{it.t}</h3>
              <p>{it.d}{it.live && <span className="gstatus"><ProgramStatus /></span>}</p>
            </div>
          ))}
        </Reveal>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ final call */
export function FinalCta() {
  return (
    <section className="final" aria-labelledby="final-title">
      <span className="final-rule" aria-hidden="true" />
      <Reveal className="final-inner">
        <h2 id="final-title">Launch in one transaction</h2>
        <p className="dim">About 0.007 SOL of account rent, plus your first buy if you want one.</p>
        <Link href="/create" className="btn cta-main">Create a token <ArrowNE /></Link>
      </Reveal>
    </section>
  );
}
