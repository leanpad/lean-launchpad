import { address } from "@solana/kit";

// A production build must say which program and cluster it is for: a missing variable must not
// silently fall back to devnet.
if (process.env.NODE_ENV === "production") {
  for (const [k, v] of [
    ["NEXT_PUBLIC_PROGRAM_ID", process.env.NEXT_PUBLIC_PROGRAM_ID],
    ["NEXT_PUBLIC_CLUSTER", process.env.NEXT_PUBLIC_CLUSTER],
    ["NEXT_PUBLIC_PINATA_GATEWAY", process.env.NEXT_PUBLIC_PINATA_GATEWAY],
  ]) {
    if (!v) throw new Error(`${k} must be set for a production build`);
  }
  if (!["devnet", "mainnet"].includes(process.env.NEXT_PUBLIC_CLUSTER!)) throw new Error("NEXT_PUBLIC_CLUSTER must be devnet or mainnet");
}

export const PROGRAM_ID = address(process.env.NEXT_PUBLIC_PROGRAM_ID ?? "T36YeatZixsoKUoPqFpqx7fXG2HvFMPMAbZX4gyyvwz");
export const CLUSTER = (process.env.NEXT_PUBLIC_CLUSTER ?? "devnet") as "devnet" | "mainnet";
export const CHAIN = `solana:${CLUSTER}` as const;
export const explorerTx = (sig: string) =>
  `https://explorer.solana.com/tx/${sig}${CLUSTER === "devnet" ? "?cluster=devnet" : ""}`;
export const explorerAddress = (a: string) =>
  `https://explorer.solana.com/address/${a}${CLUSTER === "devnet" ? "?cluster=devnet" : ""}`;
