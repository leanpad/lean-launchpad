// Reading curves and their tokens from the chain. All account data is untrusted: lengths, owners and
// the magic are checked before anything is decoded.
import { getBase58Decoder, getBase64Encoder, type Address, type Rpc, type SolanaRpcApi, address } from "@solana/kit";
import { CURVE_MAGIC, CURVE_SIZE, TOKEN_2022 } from "./constants";

export type Curve = {
  address: Address;
  bump: number;
  mint: Address;
  vault: Address;
  realSol: bigint;
  sold: bigint;
  createdAt: number; // unix seconds
  lamports: bigint;
  /** Its liquidity is in a Lean AMM pool; the curve no longer trades. */
  graduated: boolean;
};

export type TokenMetadata = { name: string; symbol: string; uri: string };

const b58 = getBase58Decoder();
const b64 = getBase64Encoder();
const dec = new TextDecoder("utf-8", { fatal: false });

function readU64(d: Uint8Array, o: number): bigint {
  return new DataView(d.buffer, d.byteOffset, d.byteLength).getBigUint64(o, true);
}
const readAddr = (d: Uint8Array, o: number) => address(b58.decode(d.subarray(o, o + 32)));

export function decodeCurve(at: Address, data: Uint8Array, lamports: bigint): Curve | null {
  if (data.length !== CURVE_SIZE) return null;
  for (let i = 0; i < 8; i++) if (data[i] !== CURVE_MAGIC[i]) return null;
  return {
    address: at,
    bump: data[8],
    mint: readAddr(data, 16),
    vault: readAddr(data, 48),
    realSol: readU64(data, 80),
    sold: readU64(data, 88),
    createdAt: Number(readU64(data, 96)),
    lamports,
    graduated: data[9] === 1,
  };
}

/** The name, symbol and URI in a Token-2022 mint's metadata extension (TLV type 19), or null. */
export function decodeMetadata(data: Uint8Array): TokenMetadata | null {
  if (data.length < 166 || data[165] !== 1) return null;
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let o = 166;
  while (o + 4 <= data.length) {
    const type = dv.getUint16(o, true);
    const len = dv.getUint16(o + 2, true);
    const end = o + 4 + len;
    if (end > data.length) return null;
    if (type === 19) {
      let p = o + 4 + 64; // update authority, mint
      const str = () => {
        if (p + 4 > end) throw new Error("short");
        const n = dv.getUint32(p, true);
        p += 4;
        if (p + n > end || n > 512) throw new Error("long");
        const s = dec.decode(data.subarray(p, p + n));
        p += n;
        return s;
      };
      try {
        // control, zero-width and text-direction characters are removed: they disguise names
        const clean = (x: string) => x.replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, "");
        return { name: clean(str()), symbol: clean(str()), uri: str() };
      } catch {
        return null;
      }
    }
    if (type === 0) return null;
    o = end;
  }
  return null;
}

function bytes(data: readonly [string, string] | readonly string[]): Uint8Array {
  return new Uint8Array(b64.encode(data[0]));
}

export async function fetchCurve(rpc: Rpc<SolanaRpcApi>, program: Address, at: Address): Promise<Curve | null> {
  const { value } = await rpc.getAccountInfo(at, { encoding: "base64", commitment: "confirmed" }).send();
  if (!value || value.owner !== program) return null;
  return decodeCurve(at, bytes(value.data), value.lamports);
}

/** Every curve of the program, newest first. */
export async function listCurves(rpc: Rpc<SolanaRpcApi>, program: Address): Promise<Curve[]> {
  const res = await rpc
    .getProgramAccounts(program, {
      encoding: "base64",
      commitment: "confirmed",
      filters: [
        { dataSize: BigInt(CURVE_SIZE) },
        { memcmp: { offset: 0n, bytes: b58.decode(CURVE_MAGIC) as never, encoding: "base58" } },
      ],
    })
    .send();
  const curves: Curve[] = [];
  for (const { pubkey, account } of res) {
    const c = decodeCurve(pubkey, bytes(account.data), account.lamports);
    if (c) curves.push(c);
  }
  return curves.sort((a, b) => b.createdAt - a.createdAt);
}

/** The metadata of many mints, in batches of 100. Mints not owned by Token-2022 give null. */
export async function fetchMetadata(rpc: Rpc<SolanaRpcApi>, mints: Address[]): Promise<(TokenMetadata | null)[]> {
  const out: (TokenMetadata | null)[] = [];
  for (let i = 0; i < mints.length; i += 100) {
    const { value } = await rpc
      .getMultipleAccounts(mints.slice(i, i + 100), { encoding: "base64", commitment: "confirmed" })
      .send();
    for (const acc of value) out.push(acc && acc.owner === TOKEN_2022 ? decodeMetadata(bytes(acc.data)) : null);
  }
  return out;
}

/** A Token-2022 account's balance, 0 if it does not exist. */
export async function fetchTokenBalance(rpc: Rpc<SolanaRpcApi>, ata: Address): Promise<bigint> {
  const { value } = await rpc.getAccountInfo(ata, { encoding: "base64", commitment: "confirmed" }).send();
  if (!value || value.owner !== TOKEN_2022) return 0n;
  const d = bytes(value.data);
  return d.length >= 72 ? readU64(d, 64) : 0n;
}

/** The curve that trades `mint` (the mint is recorded at offset 16), or null. */
export async function findCurveByMint(rpc: Rpc<SolanaRpcApi>, program: Address, mint: Address): Promise<Curve | null> {
  const res = await rpc
    .getProgramAccounts(program, {
      encoding: "base64",
      commitment: "confirmed",
      filters: [
        { dataSize: BigInt(CURVE_SIZE) },
        { memcmp: { offset: 0n, bytes: b58.decode(CURVE_MAGIC) as never, encoding: "base58" } },
        { memcmp: { offset: 16n, bytes: mint as never, encoding: "base58" } },
      ],
    })
    .send();
  for (const { pubkey, account } of res) {
    const c = decodeCurve(pubkey, bytes(account.data), account.lamports);
    if (c && c.mint === mint) return c;
  }
  return null;
}
