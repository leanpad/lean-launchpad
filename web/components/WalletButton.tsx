"use client";
import { useSelectedWalletAccount } from "@solana/react";
import { useConnect, type UiWallet } from "@wallet-standard/react";
import { useEffect, useState } from "react";
import { short } from "@/lib/format";

function WalletOption({ wallet, onDone }: { wallet: UiWallet; onDone: () => void }) {
  const [, setAccount] = useSelectedWalletAccount();
  const [busy, connect] = useConnect(wallet);
  const [err, setErr] = useState<string>();
  return (
    <button
      className="wallet-option"
      disabled={busy}
      onClick={async () => {
        setErr(undefined);
        try {
          const accounts = await connect();
          if (accounts[0]) {
            setAccount(accounts[0]);
            onDone();
          }
        } catch (e) {
          setErr(e instanceof Error ? e.message : "could not connect");
        }
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={wallet.icon} alt="" width={28} height={28} />
      <span>{busy ? "Connecting…" : wallet.name}</span>
      {err && <small className="error">{err}</small>}
    </button>
  );
}

/** On a phone with no wallet in the page: open this page inside a wallet app's browser. */
function MobileLinks() {
  const [url, setUrl] = useState("");
  useEffect(() => setUrl(window.location.href), []);
  if (!url) return null;
  const u = encodeURIComponent(url);
  const ref = encodeURIComponent(new URL(url).origin);
  return (
    <div className="mobile-links">
      <p>No wallet found in this browser. Open this page in your wallet app:</p>
      <a className="btn" href={`https://phantom.app/ul/browse/${u}?ref=${ref}`}>Open in Phantom</a>
      <a className="btn" href={`https://solflare.com/ul/v1/browse/${u}?ref=${ref}`}>Open in Solflare</a>
    </div>
  );
}

export function WalletButton() {
  const [account, setAccount, wallets] = useSelectedWalletAccount();
  const [open, setOpen] = useState(false);
  if (account) {
    return (
      <button className="btn wallet" onClick={() => setAccount(undefined)} title="Disconnect">
        {short(account.address)} ✕
      </button>
    );
  }
  return (
    <>
      <button className="btn primary" onClick={() => setOpen(true)}>Connect wallet</button>
      {open && (
        <div className="modal" onClick={() => setOpen(false)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <h3>Connect a wallet</h3>
            {wallets.length === 0 ? <MobileLinks /> : wallets.map((w) => <WalletOption key={w.name} wallet={w} onDone={() => setOpen(false)} />)}
            <button className="btn ghost" onClick={() => setOpen(false)}>Close</button>
          </div>
        </div>
      )}
    </>
  );
}
