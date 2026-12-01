import Link from "next/link";
import { AuroraGL } from "./AuroraGL";
import { ArrowNE } from "./Icons";

const TITLE = "Launch a token on a curve proven in Lean";

/** Home hero: hairline grid with dot squares at the crossings, drawn in on load, then the headline
words blur in one by one. Pure CSS animation (globals.css), off under reduced motion. */
export function Hero() {
  // inner rules run down the header's edges (same width rule as .top: --page, 20 px from the window
  // on narrow screens); outer dashed rules sit near the window's edges
  const inner = ["max(20px, calc(50% - var(--page) / 2))", "min(calc(100% - 20px), calc(50% + var(--page) / 2))"];
  const outer = ["3%", "97%"];
  // the first row sits 36 px under the header (10 px from the top, 56 px tall); inner rules start there
  const rows = ["102px", "calc(100% - 48px)"];
  return (
    <section className="hero" aria-labelledby="hero-title">
      {outer.map((x) => <span key={x} className="rule-v dash" style={{ left: x }} aria-hidden="true" />)}
      {inner.map((x) => <span key={x} className="rule-v" style={{ left: x, top: rows[0] }} aria-hidden="true" />)}
      {rows.map((y) => <span key={y} className="rule-h" style={{ top: y }} aria-hidden="true" />)}
      {rows.flatMap((y, r) => [
        ...outer.map((x) => <span key={`o${x}${y}`} className="node out" style={{ left: x, top: y }} aria-hidden="true" />),
        ...inner.map((x, i) => <span key={`i${x}${y}`} className={`node${r === 0 && i === 0 ? " lit" : ""}`} style={{ left: x, top: y }} aria-hidden="true" />),
      ])}
      <div className="hero-glow" aria-hidden="true" />
      <AuroraGL />
      <div className="aurora" aria-hidden="true">
        <span className="m m1" /><span className="m m2" /><span className="m m3" /><span className="m m4" />
        <span className="corner l" /><span className="corner r" /><span className="rim" />
      </div>
      <div className="hero-inner">
        <h1 id="hero-title">
          {TITLE.split(" ").map((w, i) => (
            <span key={i} className="w" style={{ "--i": i } as React.CSSProperties}>{w}{i < TITLE.split(" ").length - 1 ? " " : ""}</span>
          ))}
        </h1>
        <p>A fixed billion tokens on a bonding curve that graduates to Lean AMM. No admin, no fees, and every sell is paid from the curve&apos;s own SOL.</p>
        <div className="ctas">
          <Link href="/create" className="btn cta-main cta-aurora">Create a token <ArrowNE /></Link>
          <Link href="/launches" className="btn quiet">Explore launches <ArrowNE /></Link>
        </div>
        <div className="facts"><span>1B fixed supply</span><span>No mint, no freeze</span><span>Proofs checked by Lean</span><span>Verified build on-chain</span></div>
      </div>
    </section>
  );
}
