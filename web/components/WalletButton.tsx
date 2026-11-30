"use client";
import { useSelectedWalletAccount } from "@solana/react";
import { useConnect, type UiWallet } from "@wallet-standard/react";
import { useEffect, useRef, useState } from "react";
import { Avatar } from "./Bits";
import { explorerAddress } from "@/lib/config";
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

/** Connected: a pill (avatar, short address) with a small menu. Not connected: a Connect button that opens
the wallet picker. `size="lg"` for the big buttons inside the create and trade boxes. */
export function WalletButton({ size = "sm" }: { size?: "sm" | "lg" }) {
  const [account, setAccount, wallets] = useSelectedWalletAccount();
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setMenu(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [menu]);

  if (account) {
    const wallet = wallets.find((w) => w.accounts.some((a) => a.address === account.address));
    return (
      <div className="wallet-wrap" ref={box}>
        <button className="wallet-pill" onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-haspopup="menu">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {wallet?.icon ? <img src={wallet.icon} alt="" width={20} height={20} /> : <Avatar address={account.address} size={20} />}
          <span className="num">{short(account.address)}</span>
          <svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><path d="M3 4.8 6 7.8l3-3" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
        {menu && (
          <div className="wallet-menu" role="menu">
            <div className="wm-head"><Avatar address={account.address} size={28} /><div><b className="num">{short(account.address)}</b><span className="faint small">{wallet?.name ?? "Wallet"}</span></div></div>
            <button role="menuitem" onClick={() => navigator.clipboard.writeText(account.address).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200); })}>
              {copied ? "Copied" : "Copy address"}
            </button>
            <a role="menuitem" href={explorerAddress(account.address)} target="_blank" rel="noreferrer" onClick={() => setMenu(false)}>View on explorer</a>
            <button role="menuitem" className="danger" onClick={() => { setMenu(false); setAccount(undefined); }}>Disconnect</button>
          </div>
        )}
      </div>
    );
  }
  return (
    <>
      <button className={`btn cta-main ${size === "lg" ? "" : "small connect"}`} onClick={() => setOpen(true)}>{size === "lg" ? "Connect wallet" : "Connect"}</button>
      {open && (
        <div className="modal" onClick={() => setOpen(false)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <h3>Connect a wallet</h3>
            {wallets.length === 0 ? <MobileLinks /> : wallets.map((w) => <WalletOption key={w.name} wallet={w} onDone={() => setOpen(false)} />)}
            <button className="btn quiet" onClick={() => setOpen(false)}>Close</button>
          </div>
        </div>
      )}
    </>
  );
}
