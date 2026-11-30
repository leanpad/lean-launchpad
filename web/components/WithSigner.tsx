"use client";
import { useSelectedWalletAccount, useWalletAccountTransactionSigner } from "@solana/react";
import type { TransactionModifyingSigner } from "@solana/kit";
import type { UiWalletAccount } from "@wallet-standard/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CHAIN } from "@/lib/config";
import { WalletButton } from "./WalletButton";

function Inner({ account, children }: { account: UiWalletAccount; children: (s: TransactionModifyingSigner) => ReactNode }) {
  const signer = useWalletAccountTransactionSigner(account, CHAIN);
  return <>{children(signer)}</>;
}

/** Renders `children` with the connected wallet's signer, or a connect button. */
export function WithSigner({ children, prompt = "Connect a wallet to continue." }: {
  children: (s: TransactionModifyingSigner) => ReactNode; prompt?: string;
}) {
  const [account] = useSelectedWalletAccount();
  if (!account) return <div className="panel connect-prompt rise"><p>{prompt}</p><WalletButton size="lg" /></div>;
  return <Inner key={account.address} account={account}>{children}</Inner>;
}

/** Reads the connected wallet's signer and hands it up, once per account. Rendering nothing itself, it can
come and go without disturbing what is beside it.
With some wallets (Phantom) the hook returns a new signer object on every render. Handing each one up
re-rendered the parent, which made another one: an endless stream of updates that kept the page from
ever handling a link click. Every signer for the same account signs the same way, so the first is kept. */
function SignerProbe({ account, onSigner }: { account: UiWalletAccount; onSigner: (s: TransactionModifyingSigner | null) => void }) {
  const signer = useWalletAccountTransactionSigner(account, CHAIN);
  const handed = useRef(false);
  useEffect(() => {
    if (handed.current) return;
    handed.current = true;
    onSigner(signer);
  }, [signer, onSigner]);
  // on disconnect or account switch (the probe is keyed by address); resetting the flag also keeps React's
  // development double-mount from leaving the signer at null
  useEffect(() => () => { handed.current = false; onSigner(null); }, [onSigner]);
  return null;
}

/** Renders `children` with the connected wallet's signer, or with null when none is connected. `children` stay
mounted across connecting and disconnecting, so a half-filled form keeps what was typed. */
export function WithMaybeSigner({ children }: { children: (s: TransactionModifyingSigner | null) => ReactNode }) {
  const [account] = useSelectedWalletAccount();
  const [signer, setSigner] = useState<TransactionModifyingSigner | null>(null);
  return (
    <>
      {account ? <SignerProbe key={account.address} account={account} onSigner={setSigner} /> : null}
      {children(account ? signer : null)}
    </>
  );
}
