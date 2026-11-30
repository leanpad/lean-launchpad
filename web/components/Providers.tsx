"use client";
import { SelectedWalletAccountContextProvider } from "@solana/react";
import type { UiWallet } from "@wallet-standard/react";
import { useEffect, type ReactNode } from "react";
import { CHAIN, CLUSTER } from "@/lib/config";

const KEY = "lean-launchpad:wallet";
const stateSync = {
  getSelectedWallet: () => (typeof window === "undefined" ? null : localStorage.getItem(KEY)),
  storeSelectedWallet: (k: string) => localStorage.setItem(KEY, k),
  deleteSelectedWallet: () => localStorage.removeItem(KEY),
};

/** Wallets that can sign transactions on this app's cluster. */
const filterWallets = (w: UiWallet) => w.chains.includes(CHAIN) && w.features.includes("solana:signTransaction");

let mwaRegistered = false;
let testRegistered = false;

export function Providers({ children }: { children: ReactNode }) {
  useEffect(() => {
    if (!testRegistered && process.env.NODE_ENV !== "production" && process.env.NEXT_PUBLIC_TEST_WALLET === "1" && CLUSTER === "devnet") {
      testRegistered = true;
      import("./TestWallet").then((m) => m.registerTestWallet());
    }
  }, []);
  useEffect(() => {
    // Android browsers: Mobile Wallet Adapter opens the phone's installed wallet app.
    if (mwaRegistered || !/android/i.test(navigator.userAgent)) return;
    mwaRegistered = true;
    import("@solana-mobile/wallet-standard-mobile").then((m) =>
      m.registerMwa({
        appIdentity: { name: "Lean Launchpad", uri: window.location.origin, icon: "/icon.svg" },
        authorizationCache: m.createDefaultAuthorizationCache(),
        chains: [CHAIN],
        chainSelector: m.createDefaultChainSelector(),
        onWalletNotFound: m.createDefaultWalletNotFoundHandler(),
      }),
    );
  }, []);
  return (
    <SelectedWalletAccountContextProvider filterWallets={filterWallets} stateSync={stateSync}>
      {children}
    </SelectedWalletAccountContextProvider>
  );
}
