"use client";
// "Verified on-chain": how the code on mainnet is tied to the proofs, with OtterSec's verdict read live.
import { useEffect, useState } from "react";
import { Reveal } from "@/components/Reveal";
import { CopyChip } from "@/components/Bits";
import { ArrowNE } from "@/components/Icons";
import { PROGRAM_ID, explorerAddress } from "@/lib/config";
import { ago } from "@/lib/format";
import { untilOk } from "@/lib/retry";

const REPO = "https://github.com/leanpad/lean-launchpad";
type Status = { verified: boolean; commit?: string; repo?: string; hash?: string; checkedAt?: string };

function useVerified(): Status | null {
  const [s, setS] = useState<Status | null>(null);
  useEffect(() => {
    let alive = true;
    untilOk(async () => {
      const r = await fetch("/api/verified");
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as Status;
      if (alive) setS(j);
    }, () => alive);
    return () => { alive = false; };
  }, []);
  return s;
}

const STEPS = [
  { n: "01", t: "Proven", d: "The program's arithmetic is proven in Lean 4. The build starts by checking every theorem: a proof that fails leaves no program to deploy." },
  { n: "02", t: "Reproducible", d: "Anyone can rebuild the program from the public repository and get the same bytes, then compare them with mainnet:" },
  { n: "03", t: "Verified", d: "OtterSec's verifier rebuilt it from a public commit, proofs included, and matched the program on mainnet. That is the verified mark on Solscan and the Solana Explorer." },
];

export function VerifySection() {
  const s = useVerified();
  const commit = s?.commit;
  const checked = s?.checkedAt ? Math.floor(Date.parse(`${s.checkedAt.replace(/Z?$/, "Z")}`) / 1000) : null;
  return (
    <section className="section" aria-labelledby="verify-title">
      <div className="wrap split">
        <Reveal className="split-text">
          <p className="eyebrow">Verified on-chain</p>
          <h2 id="verify-title">Don&apos;t trust the site. Check the chain.</h2>
          <ol className="vsteps">
            {STEPS.map((st) => (
              <li key={st.n}>
                <span className="vs-n num">{st.n}</span>
                <div>
                  <h3>{st.t}</h3>
                  <p>{st.d}</p>
                  {st.n === "02" && <code className="cmd">make onchain</code>}
                </div>
              </li>
            ))}
          </ol>
        </Reveal>
        <Reveal className="panel vcard" delay={80}>
          <div className="vcard-head">
            <span className="faint small">OtterSec verified build</span>
            <span className={`vstatus ${s === null ? "wait" : s.verified ? "ok" : "no"}`}>
              <i aria-hidden="true" />{s === null ? "Checking…" : s.verified ? "Verified" : "Not verified"}
            </span>
          </div>
          <dl className="kv tight">
            <div><dt>Program</dt><dd><CopyChip value={PROGRAM_ID} /></dd></div>
            <div><dt>Source</dt><dd>{commit
              ? <a href={`${REPO}/tree/${commit}`} target="_blank" rel="noreferrer" className="mono">leanpad/lean-launchpad @ {commit.slice(0, 7)} <ArrowNE /></a>
              : <span className="faint">…</span>}</dd></div>
            <div><dt>On-chain hash</dt><dd className="mono small">{s?.hash ? `${s.hash.slice(0, 10)}…${s.hash.slice(-6)}` : "…"}</dd></div>
            <div><dt>Last checked</dt><dd className="small">{checked ? ago(checked) : "…"}</dd></div>
          </dl>
          <div className="vlinks">
            <a className="vlink" href={`https://verify.osec.io/status/${PROGRAM_ID}`} target="_blank" rel="noreferrer">OtterSec <ArrowNE /></a>
            <a className="vlink" href={`https://solscan.io/account/${PROGRAM_ID}`} target="_blank" rel="noreferrer">Solscan <ArrowNE /></a>
            <a className="vlink" href={explorerAddress(PROGRAM_ID)} target="_blank" rel="noreferrer">Explorer <ArrowNE /></a>
            <a className="vlink" href={REPO} target="_blank" rel="noreferrer">Source <ArrowNE /></a>
          </div>
          <p className="faint small vnote">Verified means the code on chain is the public code. It is not an audit: read what the proofs cover in the repository.</p>
        </Reveal>
      </div>
    </section>
  );
}
