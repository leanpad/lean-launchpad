"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { TransactionModifyingSigner } from "@solana/kit";
import { MAX_NAME, MAX_SYMBOL, buildLaunch, quoteBuy, sendInstructions, validateLaunchText } from "@lean-launchpad/client";
import { WithSigner } from "@/components/WithSigner";
import { connection } from "@/lib/chain";
import { PROGRAM_ID, explorerTx } from "@/lib/config";
import { explain } from "@/lib/errors";
import { parseSol, tokens } from "@/lib/format";

const STEPS = ["Upload image", "Upload metadata", "Approve in wallet", "Confirmed on chain"];

function CreateForm({ signer }: { signer: TransactionModifyingSigner }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [description, setDescription] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string>();
  const [firstBuy, setFirstBuy] = useState("");
  const [step, setStep] = useState(-1);
  const [err, setErr] = useState<string>();
  const [sig, setSig] = useState<string>();

  useEffect(() => {
    if (!file) return setPreview(undefined);
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  const buyLamports = firstBuy.trim() ? parseSol(firstBuy) : 0n;
  const quote = buyLamports ? quoteBuy({ realSol: 0n, sold: 0n }, buyLamports) : null;
  const busy = step >= 0 && !err;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(undefined);
    const n = name.trim(), s = symbol.trim().toUpperCase();
    const bad = validateLaunchText(n, s, "x");
    if (bad) return setErr(bad);
    if (!file) return setErr("Choose an image.");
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
        body: JSON.stringify({ name: n, symbol: s, description: description.trim(), image: img.url }),
      }).then((r) => r.json());
      if (!md.url) throw new Error(md.error ?? "metadata upload failed");
      setStep(2);
      const c = connection();
      const launch = await buildLaunch(c.rpc, {
        program: PROGRAM_ID, creator: signer, name: n, symbol: s, uri: md.url,
        firstBuyLamports: buyLamports || undefined,
      });
      const r = await sendInstructions(c, signer, launch.instructions);
      setSig(r.signature);
      setStep(3);
      router.push(`/token/${launch.accounts.mint}`);
    } catch (e) {
      setErr(explain(e));
    }
  }

  return (
    <form className="panel" onSubmit={submit}>
      <label>Name (up to {MAX_NAME} characters)</label>
      <input value={name} onChange={(e) => setName(e.target.value)} maxLength={MAX_NAME} required disabled={busy} />
      <label>Symbol (up to {MAX_SYMBOL})</label>
      <input value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} maxLength={MAX_SYMBOL} required disabled={busy} />
      <label>Description (optional)</label>
      <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} disabled={busy} />
      <label>Image (PNG, JPEG, GIF or WebP, up to 1 MB)</label>
      <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} disabled={busy} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {preview && <img className="preview" src={preview} alt="" />}
      <label>Your first buy in SOL (optional; you buy before anyone else, in the same transaction)</label>
      <input inputMode="decimal" placeholder="0" value={firstBuy} onChange={(e) => setFirstBuy(e.target.value)} disabled={busy} />
      {quote && <p className="dim">You get {tokens(quote.out)} tokens.</p>}
      <p className="dim">
        1,000,000,000 tokens, fixed. After launch the program gives nobody, you included, a way to mint,
        freeze, change the metadata or take SOL out of the curve (see the program&apos;s upgrade status at the
        bottom of the page). You pay about 0.007 SOL in account rent plus the first buy.
      </p>
      {step >= 0 && (
        <ul className="steps">
          {STEPS.map((t, i) => <li key={t} className={i < step || (i === step && step === 3) ? "done" : ""}>{t}</li>)}
        </ul>
      )}
      {err && <p className="error">{err}</p>}
      {sig && <p><a href={explorerTx(sig)} target="_blank" rel="noreferrer">View transaction</a></p>}
      <button className="btn primary wide" disabled={busy}>{busy ? "Launching…" : "Launch"}</button>
    </form>
  );
}

export default function CreatePage() {
  return (
    <div className="form">
      <h1>Launch a token</h1>
      <WithSigner>{(signer) => <CreateForm signer={signer} />}</WithSigner>
    </div>
  );
}
