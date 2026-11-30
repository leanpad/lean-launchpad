"use client";
import { useSelectedWalletAccount, useWalletAccountTransactionSigner } from "@solana/react";
import type { TransactionModifyingSigner } from "@solana/kit";
import type { UiWalletAccount } from "@wallet-standard/react";
import { useEffect, useState, type ReactNode } from "react";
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

/** Reads the connected wallet's signer and hands it up. Rendering nothing itself, it can come and go
without disturbing what is beside it. */
function SignerProbe({ account, onSigner }: { account: UiWalletAccount; onSigner: (s: TransactionModifyingSigner | null) => void }) {
  const signer = useWalletAccountTransactionSigner(account, CHAIN);
  useEffect(() => { onSigner(signer); return () => onSigner(null); }, [signer, onSigner]);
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
