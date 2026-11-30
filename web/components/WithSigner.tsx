"use client";
import { useSelectedWalletAccount, useWalletAccountTransactionSigner } from "@solana/react";
import type { TransactionModifyingSigner } from "@solana/kit";
import type { UiWalletAccount } from "@wallet-standard/react";
import type { ReactNode } from "react";
import { CHAIN } from "@/lib/config";
import { WalletButton } from "./WalletButton";

function Inner({ account, children }: { account: UiWalletAccount; children: (s: TransactionModifyingSigner) => ReactNode }) {
  const signer = useWalletAccountTransactionSigner(account, CHAIN);
  return <>{children(signer)}</>;
}

/** Renders `children` with the connected wallet's signer, or a connect button. */
export function WithSigner({ children }: { children: (s: TransactionModifyingSigner) => ReactNode }) {
  const [account] = useSelectedWalletAccount();
  if (!account) return <div className="connect-prompt"><WalletButton /></div>;
  return <Inner key={account.address} account={account}>{children}</Inner>;
}
