import { address, type Address } from "@solana/kit";

export const TOKEN_2022 = address("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
export const ATA_PROGRAM = address("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
export const SYSTEM_PROGRAM = address("11111111111111111111111111111111");

/** The curve's numbers (Launchpad/Math.lean). Amounts in lamports and token base units. */
export const V0 = 30_000_000_000n; // 30 SOL virtual
export const T0 = 1_073_000_000_000_000n; // 1,073,000,000 tokens virtual
export const CAP = 793_100_000_000_000n; // sold at most
export const TOTAL = 1_000_000_000_000_000n; // fixed supply
export const DECIMALS = 6;

/** Curve account layout (Launchpad/Program.lean). */
export const CURVE_SIZE = 104;
export const CURVE_MAGIC = new TextEncoder().encode("LNCHCRV1");

/** Mint account size before the metadata is written: base + account type + metadata pointer. */
export const MINT_BASE_SIZE = 234;

/** Limits that keep the launch in one transaction (UTF-8 bytes). */
export const MAX_NAME = 32;
export const MAX_SYMBOL = 10;
export const MAX_URI = 200;

export type ProgramId = Address;
