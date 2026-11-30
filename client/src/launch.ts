// The launch: one transaction that makes the mint with its metadata, puts the whole supply in the
// curve's vault, drops every authority, creates the curve and initializes it, and optionally makes
// the creator's first buy.
import { generateKeyPairSigner, type Address, type Instruction, type Rpc, type SolanaRpcApi, type TransactionSigner } from "@solana/kit";
import { CURVE_SIZE, DECIMALS, MAX_NAME, MAX_SYMBOL, MAX_URI, MINT_BASE_SIZE, TOKEN_2022, TOTAL } from "./constants";
import * as ix from "./instructions";
import { quoteBuy } from "./math";

export type LaunchInput = {
  program: Address;
  creator: TransactionSigner;
  name: string;
  symbol: string;
  uri: string;
  firstBuyLamports?: bigint;
};

export type Launch = {
  instructions: Instruction[];
  mint: TransactionSigner;
  curve: TransactionSigner;
  accounts: ix.CurveAccounts;
  firstBuy?: { cost: bigint; out: bigint };
};

const byteLen = (s: string) => new TextEncoder().encode(s).length;

export function validateLaunchText(name: string, symbol: string, uri: string): string | null {
  if (byteLen(name) === 0 || byteLen(name) > MAX_NAME) return `name must be 1-${MAX_NAME} bytes`;
  if (byteLen(symbol) === 0 || byteLen(symbol) > MAX_SYMBOL) return `symbol must be 1-${MAX_SYMBOL} bytes`;
  if (byteLen(uri) > MAX_URI) return `URI must be at most ${MAX_URI} bytes`;
  return null;
}

/** The mint's final size, once Token-2022 has appended the metadata. */
export function mintFullSize(name: string, symbol: string, uri: string): number {
  return MINT_BASE_SIZE + 4 + 32 + 32 + 4 + byteLen(name) + 4 + byteLen(symbol) + 4 + byteLen(uri) + 4;
}

export async function buildLaunch(rpc: Rpc<SolanaRpcApi>, input: LaunchInput): Promise<Launch> {
  const { program, creator, name, symbol, uri, firstBuyLamports } = input;
  const bad = validateLaunchText(name, symbol, uri);
  if (bad) throw new Error(bad);
  const [mint, curve] = await Promise.all([generateKeyPairSigner(), generateKeyPairSigner()]);
  const [[auth, bump], mintRent, curveRent] = await Promise.all([
    ix.findCurveAuthority(program, curve.address),
    rpc.getMinimumBalanceForRentExemption(BigInt(mintFullSize(name, symbol, uri))).send(),
    rpc.getMinimumBalanceForRentExemption(BigInt(CURVE_SIZE)).send(),
  ]);
  const vault = await ix.findAta(auth, mint.address);
  const accounts = { curve: curve.address, auth, mint: mint.address, vault };
  const instructions: Instruction[] = [
    ix.createAccount(creator, mint, mintRent, MINT_BASE_SIZE, TOKEN_2022),
    ix.initMetadataPointer(mint.address),
    ix.initMint2(mint.address, DECIMALS, creator.address),
    ix.initMetadata(mint.address, creator.address, creator, name, symbol, uri),
    ix.dropMetadataAuthority(mint.address, creator),
    ix.createAtaIdempotent(creator, vault, auth, mint.address),
    ix.mintTo(mint.address, vault, creator, TOTAL),
    ix.dropMintAuthority(mint.address, creator),
    ix.createAccount(creator, curve, curveRent, CURVE_SIZE, program),
    ix.initCurve(program, curve, auth, mint.address, vault, bump),
  ];
  let firstBuy: Launch["firstBuy"];
  if (firstBuyLamports && firstBuyLamports > 0n) {
    // a new curve's state is known exactly, so the first buy's output is too
    firstBuy = quoteBuy({ realSol: 0n, sold: 0n }, firstBuyLamports);
    const ata = await ix.findAta(creator.address, mint.address);
    instructions.push(ix.createAtaIdempotent(creator, ata, creator.address, mint.address));
    instructions.push(ix.buy(program, accounts, creator, ata, firstBuyLamports, firstBuy.out));
  }
  return { instructions, mint, curve, accounts, firstBuy };
}
