"use client";
// DEVELOPMENT ONLY: a Wallet Standard wallet holding a throwaway devnet keypair kept in this browser's
// localStorage, so the app can be driven without a wallet extension (in tests, or a headless browser).
// It registers only when NEXT_PUBLIC_TEST_WALLET=1 and the cluster is devnet, and never in production.
import { registerWallet } from "@wallet-standard/wallet";
import {
  createKeyPairFromPrivateKeyBytes, getAddressEncoder, getAddressFromPublicKey,
  getTransactionDecoder, getTransactionEncoder, signBytes, type Address,
} from "@solana/kit";

const KEY = "lean-launchpad:test-wallet-seed";
const ICON = "data:image/svg+xml;base64," + btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#f5a623"/><text x="16" y="22" font-size="16" text-anchor="middle" font-family="sans-serif">T</text></svg>');

export async function registerTestWallet() {
  let hex = localStorage.getItem(KEY);
  if (!hex) {
    hex = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
    localStorage.setItem(KEY, hex);
  }
  const seed = new Uint8Array(hex.match(/../g)!.map((h) => parseInt(h, 16)));
  const kp = await createKeyPairFromPrivateKeyBytes(seed);
  const addr: Address = await getAddressFromPublicKey(kp.publicKey);
  console.info(`[test wallet] devnet address ${addr}`);
  const chains = ["solana:devnet"] as const;
  const account = {
    address: addr,
    publicKey: new Uint8Array(getAddressEncoder().encode(addr)),
    chains,
    features: ["solana:signTransaction"] as const,
  };
  const dec = getTransactionDecoder();
  const enc = getTransactionEncoder();
  registerWallet({
    version: "1.0.0",
    name: "Test wallet (devnet)",
    icon: ICON as `data:image/svg+xml;base64,${string}`,
    chains,
    accounts: [account],
    features: {
      "standard:connect": { version: "1.0.0", connect: async () => ({ accounts: [account] }) },
      "standard:events": { version: "1.0.0", on: () => () => {} },
      "solana:signTransaction": {
        version: "1.0.0",
        supportedTransactionVersions: ["legacy", 0],
        signTransaction: async (...inputs: { transaction: Uint8Array }[]) =>
          Promise.all(inputs.map(async ({ transaction }) => {
            const tx = dec.decode(transaction);
            const sig = await signBytes(kp.privateKey, tx.messageBytes);
            return { signedTransaction: new Uint8Array(enc.encode({ ...tx, signatures: { ...tx.signatures, [addr]: sig } })) };
          })),
      },
    },
  } as never);
}
