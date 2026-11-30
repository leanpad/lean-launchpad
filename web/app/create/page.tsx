"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { TransactionModifyingSigner } from "@solana/kit";
import { CAP, MAX_NAME, MAX_SYMBOL, buildLaunch, quoteBuy, sendInstructions, validateLaunchText } from "@lean-launchpad/client";
import { DropZone } from "@/components/Bits";
import { Cropper } from "@/components/Cropper";
import { ArrowNE } from "@/components/Icons";
import { Loader, type LoaderState } from "@/components/Loader";
import { WalletButton } from "@/components/WalletButton";
import { WithMaybeSigner } from "@/components/WithSigner";
import { connection } from "@/lib/chain";
import { PROGRAM_ID, explorerTx } from "@/lib/config";
import { explain } from "@/lib/errors";
import { parseSol, tokens } from "@/lib/format";

// Each step of a launch, with the checker-loader state that animates while it runs.
const STEPS: { title: string; note: string; state: LoaderState }[] = [
  { title: "Uploading image", note: "Pinning it to IPFS", state: "extracting" },
  { title: "Writing metadata", note: "Name, symbol and image, pinned to IPFS", state: "defining" },
  { title: "Approve in your wallet", note: "One transaction: mint, metadata, curve and your first buy", state: "deciding" },
  { title: "Confirming on chain", note: "Usually a few seconds", state: "generating" },
];
const QUICK = ["0", "0.1", "0.5", "1"];
const RENT = 0.007; // SOL, about: mint with metadata, curve, vault, your token account
const LAUNCH_MCAP = 27.96;

function Composer({ signer }: { signer: TransactionModifyingSigner | null }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [description, setDescription] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [raw, setRaw] = useState<File | null>(null); // picked or dropped, waiting to be cropped
  const [preview, setPreview] = useState<string>();
  const [firstBuy, setFirstBuy] = useState("0");
  const [custom, setCustom] = useState(false);
  const [step, setStep] = useState(-1);
  const [err, setErr] = useState<string>();
  const [sig, setSig] = useState<string>();
  const [done, setDone] = useState<string>(); // the new token's page, once launched

  useEffect(() => {
    if (!file) return setPreview(undefined);
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  const buyLamports = firstBuy.trim() ? parseSol(firstBuy) : 0n;
  const quote = useMemo(() => (buyLamports ? quoteBuy({ realSol: 0n, sold: 0n }, buyLamports) : null), [buyLamports]);
  const pctSupply = quote ? Number((quote.out * 10000n) / 1_000_000_000_000_000n) / 100 : 0;
  const pctCurve = quote ? Number((quote.out * 10000n) / CAP) / 100 : 0;
  const busy = step >= 0 && !err;
  const sym = symbol.trim(); // kept exactly as typed: Ticker, TICKER, ticker…
  const ready = !!name.trim() && !!sym && !!file && buyLamports !== null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!signer) return;
    setErr(undefined);
    const n = name.trim();
    const bad = validateLaunchText(n, sym, "x");
    if (bad) return setErr(bad);
    if (!file) return setErr("Add an image.");
    if (file.size > 1024 * 1024) return setErr("The image must be at most 1 MB.");
    if (buyLamports === null) return setErr("The first buy is not a valid SOL amount.");
    try {
      setStep(0);
      const fd = new FormData();
      fd.append("file", file);
      const img = await fetch("/api/upload/image", { method: "POST", body: fd }).then((r) => r.json());
      if (!img.url) throw new Error(img.error ?? "image upload failed");
      setStep(1);
      const md = await fetch("/api/upload/metadata", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: n, symbol: sym, description: description.trim(), image: img.url }),
      }).then((r) => r.json());
      if (!md.url) throw new Error(md.error ?? "metadata upload failed");
      setStep(2);
      const c = connection();
      const launch = await buildLaunch(c.rpc, {
        program: PROGRAM_ID, creator: signer, name: n, symbol: sym, uri: md.url,
        firstBuyLamports: buyLamports || undefined,
      });
      const r = await sendInstructions(c, signer, launch.instructions, { onSigned: () => setStep(3) });
      setSig(r.signature);
      // the curve's address goes along, so the token page reads that account directly: a brand-new account
      // can take a few seconds to show up in a program-wide search, but reads by address at once
      const href = `/token/${launch.accounts.mint}?curve=${launch.accounts.curve}`;
      // a fresh IPFS pin can take a while to reach the gateway: hand the token page the image we already have
      await new Promise<void>((res) => {
        const fr = new FileReader();
        fr.onload = () => { try { sessionStorage.setItem(`ll:img:${launch.accounts.mint}`, String(fr.result)); } catch { /* full */ } res(); };
        fr.onerror = () => res();
        fr.readAsDataURL(file!);
      });
      setDone(href);
      setStep(4);
      router.push(href);
    } catch (e) {
      setErr(explain(e));
    }
  }

  const buySol = buyLamports ? Number(buyLamports) / 1e9 : 0;

  return (
    <form className="composer" onSubmit={submit}>
      {raw && <Cropper file={raw} onCancel={() => setRaw(null)} onDone={(f) => { setFile(f); setRaw(null); }} />}
      <div className="composer-main surface rise" style={{ "--i": 1 } as React.CSSProperties}>
        <div className="identity">
          <DropZone preview={preview} disabled={busy} onFile={(f) => {
            setErr(undefined);
            if (!/^image\/(png|jpeg|gif|webp)$/.test(f.type)) return setErr("PNG, JPEG, GIF or WebP only.");
            if (f.size > 20 * 1024 * 1024) return setErr("That image is over 20 MB.");
            setRaw(f);
          }} />
          <div className="identity-fields">
            <label className="sr-only" htmlFor="tk-name">Name</label>
            <input id="tk-name" className="big-input" placeholder="Token name" value={name} maxLength={MAX_NAME}
              onChange={(e) => setName(e.target.value)} disabled={busy} autoComplete="off" />
            <div className="field-row">
              <label className="ticker">
                <span aria-hidden="true">$</span>
                <input placeholder="Ticker" value={symbol} maxLength={MAX_SYMBOL} aria-label="Symbol"
                  onChange={(e) => setSymbol(e.target.value.replace(/\s/g, ""))} disabled={busy} autoComplete="off" />
              </label>
              <span className="count">{name.length}/{MAX_NAME}</span>
            </div>
          </div>
        </div>

        <div className="block">
          <div className="block-head"><label className="field-label" htmlFor="tk-desc">Description</label><span className="count">{description.length}/1000</span></div>
          <textarea id="tk-desc" className="bare" placeholder="What is it, and why should anyone care? (optional)" value={description}
            maxLength={1000} onChange={(e) => setDescription(e.target.value)} disabled={busy} rows={3} />
        </div>

        <div className="block">
          <div className="block-head">
            <span className="field-label">Your first buy</span>
            <span className="faint small">Bought before anyone else, in the same transaction</span>
          </div>
          <div className="quick">
            {QUICK.map((q) => (
              <button type="button" key={q} className={`qchip${!custom && firstBuy === q ? " on" : ""}`} disabled={busy}
                onClick={() => { setCustom(false); setFirstBuy(q); }}>{q === "0" ? "None" : `${q} SOL`}</button>
            ))}
            <button type="button" className={`qchip${custom ? " on" : ""}`} disabled={busy} onClick={() => { setCustom(true); setFirstBuy(""); }}>Custom</button>
            {custom && (
              <label className="qinput">
                <input inputMode="decimal" placeholder="0.00" value={firstBuy} onChange={(e) => setFirstBuy(e.target.value)} autoFocus disabled={busy} />
                <span>SOL</span>
              </label>
            )}
          </div>
          <p className="buy-quote">
            {quote && quote.out > 0n
              ? <>You get <b className="num">{tokens(quote.out)}</b> {sym ? `$${sym}` : "tokens"} <span className="faint">· {pctSupply.toFixed(2)}% of supply, {pctCurve.toFixed(2)}% of the curve</span></>
              : buyLamports === null ? <span className="error">Not a valid SOL amount.</span>
              : <span className="faint">No first buy: anyone can be first.</span>}
          </p>
        </div>

        <div className="composer-foot">
          {err && <p className="error">{err}</p>}
          {sig && <p className="small"><a href={explorerTx(sig)} target="_blank" rel="noreferrer">View transaction</a></p>}
          {signer ? (
            <button className="btn cta-main xl" disabled={busy || !ready}>
              {busy ? "Launching…" : <>Launch {sym ? `$${sym}` : "token"} <ArrowNE /></>}
            </button>
          ) : (
            <div className="connect-inline"><span className="dim">Connect a wallet to launch</span><WalletButton size="lg" /></div>
          )}
          {!ready && signer && !busy && <p className="faint small center">Add an image, a name and a ticker.</p>}
        </div>
      </div>

      <aside className="composer-side rise" style={{ "--i": 2 } as React.CSSProperties}>
        {step >= 0 ? (
          <div className={`launching${err ? " failed" : ""}${step >= 4 ? " done" : ""}`} aria-live="polite">
            <div className="launching-img">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {preview ? <img src={preview} alt="" /> : null}
            </div>
            <div className="launching-text">
              <b>{err ? "Launch stopped" : step >= 4 ? `$${sym} is live` : `Launching $${sym}`}</b>
              <span className="dim">{err ? "Nothing was sent unless the wallet confirmed it." : step >= 4 ? "Opening your token…" : STEPS[step].note}</span>
            </div>
            <ol className="launching-steps">
              {STEPS.map((t, i) => {
                const state = i < step ? "done" : i === step ? (err ? "fail" : "on") : "todo";
                return (
                  <li key={t.title} className={state}>
                    <span className="ls-icon" aria-hidden="true">
                      {state === "on" ? <Loader state={t.state} size={18} />
                        : state === "done" ? <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M3.5 8.5l3 3 6-7" strokeLinecap="round" strokeLinejoin="round" /></svg>
                        : state === "fail" ? <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" /></svg>
                        : <i />}
                    </span>
                    {t.title}
                  </li>
                );
              })}
            </ol>
            {done && <Link href={done} className="btn cta-main launching-open">Open ${sym} <ArrowNE /></Link>}
          </div>
        ) : (
          <>
            <div className="pcard">
              <div className="pcard-img">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {preview ? <img src={preview} alt="" /> : (
                  <span className="pcard-ph" aria-hidden="true">
                    <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.2"><rect x="3.5" y="3.5" width="17" height="17" rx="3" /><circle cx="9" cy="9.5" r="1.6" /><path d="M20 15l-4.5-4.5L6 20" strokeLinejoin="round" /></svg>
                    <span>Your image</span>
                  </span>
                )}
              </div>
              <div className="pcard-body">
                <div className="pcard-name">{name.trim() || "Token name"} <span className="faint">${sym || "Ticker"}</span></div>
                <p className="pcard-desc">{description.trim() || "Your description shows here."}</p>
                <div className="pcard-stats"><span className="num">{LAUNCH_MCAP.toFixed(2)} SOL mcap</span><span className="faint">just now</span></div>
                <div className="bar"><div style={{ width: `${Math.max(pctCurve, 0)}%` }} /></div>
              </div>
            </div>
          </>
        )}
        <dl className="summary">
          <div><dt>Supply</dt><dd className="num">1,000,000,000 <span className="faint">fixed</span></dd></div>
          <div><dt>First buy</dt><dd className="num">{buySol ? `${buySol} SOL` : "None"}</dd></div>
          <div><dt>Account rent</dt><dd className="num">≈ {RENT} SOL</dd></div>
          <div className="total"><dt>Total</dt><dd className="num">≈ {(buySol + RENT).toFixed(3)} SOL</dd></div>
        </dl>
      </aside>
    </form>
  );
}

export default function CreatePage() {
  useEffect(() => { document.title = "Launch a token · Lean Launchpad"; }, []);
  return (
    <div className="create">
      <header className="create-head rise">
        <p className="eyebrow">New launch</p>
        <h1>Launch a token</h1>
        <p className="dim">One transaction makes the mint, writes the metadata and opens the curve.</p>
      </header>
      <WithMaybeSigner>{(signer) => <Composer signer={signer} />}</WithMaybeSigner>
    </div>
  );
}
