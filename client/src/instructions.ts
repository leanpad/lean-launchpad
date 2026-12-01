// Instructions, encoded by hand. Every byte layout here is the one tests/src/main.rs sends to the real
// Token-2022, ATA and System programs in LiteSVM, and Launchpad/Program.lean's header documents.
import {
  AccountRole,
  getAddressEncoder,
  getProgramDerivedAddress,
  type Address,
  type Instruction,
  type TransactionSigner,
} from "@solana/kit";
import { ATA_PROGRAM, SYSTEM_PROGRAM, TOKEN_2022 } from "./constants";

const addr = getAddressEncoder();
const enc = new TextEncoder();

export const ro = (a: Address) => ({ address: a, role: AccountRole.READONLY });
export const w = (a: Address) => ({ address: a, role: AccountRole.WRITABLE });
export const ws = (s: TransactionSigner) => ({ address: s.address, role: AccountRole.WRITABLE_SIGNER, signer: s });
export const rs = (s: TransactionSigner) => ({ address: s.address, role: AccountRole.READONLY_SIGNER, signer: s });

export function u64(n: bigint): Uint8Array {
  if (n < 0n || n > 0xffff_ffff_ffff_ffffn) throw new RangeError("amount out of range"); // never wrap silently
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, n, true);
  return b;
}
export function u32(n: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n, true);
  return b;
}
export function cat(...parts: (ArrayLike<number> & { length: number })[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
const borshStr = (s: string) => { const b = enc.encode(s); return cat(u32(b.length), b); };
const ZERO32 = new Uint8Array(32);

// ---------------------------------------------------------------- addresses

/** The curve's authority: ["curv", curve] of the program. It owns the vault. */
export function findCurveAuthority(program: Address, curve: Address) {
  return getProgramDerivedAddress({ programAddress: program, seeds: [enc.encode("curv"), addr.encode(curve)] });
}

/** Was this curve made with its authority's canonical bump? Launches made by this app always are; the
app shows and trades only those (another bump would need an authority address it cannot derive). */
export async function hasCanonicalBump(program: Address, curve: { address: Address; bump: number }): Promise<boolean> {
  const [, bump] = await findCurveAuthority(program, curve.address);
  return bump === curve.bump;
}

/** The Token-2022 associated token account of `owner` for `mint`. */
export async function findAta(owner: Address, mint: Address): Promise<Address> {
  const [a] = await getProgramDerivedAddress({
    programAddress: ATA_PROGRAM,
    seeds: [addr.encode(owner), addr.encode(TOKEN_2022), addr.encode(mint)],
  });
  return a;
}

// ---------------------------------------------------------------- system, ATA

export function createAccount(payer: TransactionSigner, account: TransactionSigner, lamports: bigint, space: number, owner: Address): Instruction {
  return {
    programAddress: SYSTEM_PROGRAM,
    accounts: [ws(payer), ws(account)],
    data: cat(u32(0), u64(lamports), u64(BigInt(space)), addr.encode(owner)),
  };
}

export function createAtaIdempotent(payer: TransactionSigner, ata: Address, owner: Address, mint: Address): Instruction {
  return {
    programAddress: ATA_PROGRAM,
    accounts: [ws(payer), w(ata), ro(owner), ro(mint), ro(SYSTEM_PROGRAM), ro(TOKEN_2022)],
    data: new Uint8Array([1]),
  };
}

// ---------------------------------------------------------------- Token-2022

/** MetadataPointer::Initialize with no authority, pointing at the mint itself. */
export function initMetadataPointer(mint: Address): Instruction {
  return { programAddress: TOKEN_2022, accounts: [w(mint)], data: cat([39, 0], ZERO32, addr.encode(mint)) };
}

/** InitializeMint2 with no freeze authority. */
export function initMint2(mint: Address, decimals: number, mintAuthority: Address): Instruction {
  return { programAddress: TOKEN_2022, accounts: [w(mint)], data: cat([20, decimals], addr.encode(mintAuthority), [0]) };
}

/** TokenMetadata Initialize (spl_token_metadata_interface:initialize_account), signed by the mint authority. */
export function initMetadata(mint: Address, updateAuthority: Address, mintAuthority: TransactionSigner, name: string, symbol: string, uri: string): Instruction {
  return {
    programAddress: TOKEN_2022,
    accounts: [w(mint), ro(updateAuthority), ro(mint), rs(mintAuthority)],
    data: cat([210, 225, 30, 162, 88, 184, 77, 141], borshStr(name), borshStr(symbol), borshStr(uri)),
  };
}

/** TokenMetadata UpdateAuthority to none: the metadata can never change again. */
export function dropMetadataAuthority(mint: Address, updateAuthority: TransactionSigner): Instruction {
  return {
    programAddress: TOKEN_2022,
    accounts: [w(mint), rs(updateAuthority)],
    data: cat([215, 228, 166, 228, 84, 100, 86, 123], ZERO32),
  };
}

export function mintTo(mint: Address, dest: Address, authority: TransactionSigner, amount: bigint): Instruction {
  return { programAddress: TOKEN_2022, accounts: [w(mint), w(dest), rs(authority)], data: cat([7], u64(amount)) };
}

/** SetAuthority(MintTokens, None): nobody can mint again. */
export function dropMintAuthority(mint: Address, authority: TransactionSigner): Instruction {
  return { programAddress: TOKEN_2022, accounts: [w(mint), rs(authority)], data: new Uint8Array([6, 0, 0]) };
}

// ---------------------------------------------------------------- the launchpad program

export function initCurve(program: Address, curve: TransactionSigner, auth: Address, mint: Address, vault: Address, bump: number): Instruction {
  return {
    programAddress: program,
    accounts: [ws(curve), w(auth), ro(mint), ro(vault), ro(SYSTEM_PROGRAM), ro(TOKEN_2022)],
    data: new Uint8Array([0, bump]),
  };
}

export type CurveAccounts = { curve: Address; auth: Address; mint: Address; vault: Address };

export function buy(program: Address, c: CurveAccounts, buyer: TransactionSigner, buyerAta: Address, maxLamports: bigint, minTokens: bigint): Instruction {
  return {
    programAddress: program,
    accounts: [ws(buyer), w(c.curve), ro(c.auth), ro(c.mint), w(c.vault), w(buyerAta), ro(SYSTEM_PROGRAM), ro(TOKEN_2022)],
    data: cat([1], u64(maxLamports), u64(minTokens)),
  };
}

export function sell(program: Address, c: CurveAccounts, seller: TransactionSigner, sellerAta: Address, tokens: bigint, minLamports: bigint): Instruction {
  return {
    programAddress: program,
    accounts: [ws(seller), w(c.curve), ro(c.mint), w(c.vault), w(sellerAta), ro(TOKEN_2022)],
    data: cat([2], u64(tokens), u64(minLamports)),
  };
}
