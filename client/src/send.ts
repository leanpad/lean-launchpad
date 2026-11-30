// Build, simulate, sign and send one version-0 transaction (every wallet signs v0). The compute limit
// is what the simulation used plus 20%, so nothing is guessed and the priority fee is not overpaid.
// The priority fee (per compute unit) follows what recently landed transactions paid to write the same
// accounts, within a floor and a cap: without one, mainnet transactions can wait or expire when it is busy.
import {
  appendTransactionMessageInstructions,
  compileTransaction,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  getTransactionMessageSize,
  pipe,
  setTransactionMessageComputeUnitLimit,
  setTransactionMessageComputeUnitPrice,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  isWritableRole,
  type Address,
  type Instruction,
  type Rpc,
  type SolanaRpcApi,
  type TransactionSigner,
} from "@solana/kit";

/** Only HTTP: confirmation polls signature statuses, so no websocket is needed (a serverless RPC
proxy cannot carry one, and public nodes allow few). */
export type Connection = { rpc: Rpc<SolanaRpcApi> };

export class SimulationError extends Error {
  constructor(message: string, public logs: readonly string[]) {
    super(message);
  }
}

/** Priority fee bounds, in micro-lamports per compute unit. A launch uses ~100k units, so the cap costs
at most ~0.0002 SOL and the floor ~0.000002 SOL on top of the 0.000005 SOL base fee. */
export const PRIORITY_FLOOR = 20_000n;
export const PRIORITY_CAP = 2_000_000n;

/** The 75th percentile of recent non-zero fees, kept between the floor and the cap. */
export function pickPriorityFee(recent: readonly bigint[]): bigint {
  const paid = recent.filter((x) => x > 0n).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const p75 = paid.length ? paid[Math.min(paid.length - 1, Math.floor(paid.length * 0.75))] : 0n;
  return p75 < PRIORITY_FLOOR ? PRIORITY_FLOOR : p75 > PRIORITY_CAP ? PRIORITY_CAP : p75;
}

/** What recent transactions paid to write these instructions' accounts (the floor if the RPC fails). */
export async function autoPriorityFee(c: Connection, instructions: Instruction[]): Promise<bigint> {
  const writable = new Set<Address>();
  for (const ix of instructions) for (const a of ix.accounts ?? []) if (isWritableRole(a.role)) writable.add(a.address);
  try {
    const fees = await c.rpc.getRecentPrioritizationFees([...writable].slice(0, 128)).send();
    return pickPriorityFee(fees.map((f) => BigInt(f.prioritizationFee)));
  } catch {
    return PRIORITY_FLOOR;
  }
}

export async function buildMessage(c: Connection, feePayer: TransactionSigner, instructions: Instruction[], opts: { microLamportsPerCu?: bigint } = {}) {
  const [{ value: blockhash }, price] = await Promise.all([
    c.rpc.getLatestBlockhash({ commitment: "confirmed" }).send(),
    opts.microLamportsPerCu ?? autoPriorityFee(c, instructions),
  ]);
  const base = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(feePayer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m),
    (m) => appendTransactionMessageInstructions(instructions, m),
    (m) => setTransactionMessageComputeUnitLimit(1_400_000, m),
    (m) => (price > 0n ? setTransactionMessageComputeUnitPrice(price, m) : m),
  );
  // simulate (no signatures needed) to learn the compute used, and to surface any error before signing
  const sim = await c.rpc
    .simulateTransaction(getBase64EncodedWireTransaction(compileTransaction(base)), {
      encoding: "base64",
      sigVerify: false,
      replaceRecentBlockhash: false,
      commitment: "confirmed",
    })
    .send();
  if (sim.value.err) {
    throw new SimulationError(`simulation failed: ${JSON.stringify(sim.value.err, (_, v) => (typeof v === "bigint" ? v.toString() : v))}`, sim.value.logs ?? []);
  }
  const used = Number(sim.value.unitsConsumed ?? 200_000n);
  const message = setTransactionMessageComputeUnitLimit(Math.ceil(used * 1.2) + 1000, base);
  return { message, unitsConsumed: used, size: getTransactionMessageSize(message) };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Send a signed transaction and wait until it is confirmed, re-sending every 2 s, until its blockhash
expires. Throws if it fails on chain or expires. */
export async function sendAndConfirm(c: Connection, wire: Parameters<Rpc<SolanaRpcApi>["sendTransaction"]>[0], signature: string, lastValidBlockHeight: bigint) {
  const send = () => c.rpc.sendTransaction(wire, { encoding: "base64", skipPreflight: true, maxRetries: 0n }).send();
  await send();
  for (let i = 1; ; i++) {
    await sleep(1000);
    const { value } = await c.rpc.getSignatureStatuses([signature as never]).send();
    const st = value[0];
    if (st?.err) throw new Error(`transaction failed: ${JSON.stringify(st.err, (_, v) => (typeof v === "bigint" ? v.toString() : v))}`);
    if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) return;
    if (i % 2 === 0) {
      const height = await c.rpc.getBlockHeight({ commitment: "confirmed" }).send();
      if (height > lastValidBlockHeight) {
        // it may still have landed in its last valid blocks: look once more before calling it expired,
        // so a user is never told to retry a trade that went through
        await sleep(2000);
        const { value: last } = await c.rpc.getSignatureStatuses([signature as never], { searchTransactionHistory: true }).send();
        if (last[0] && !last[0].err) return;
        if (last[0]?.err) throw new Error("transaction failed on chain");
        throw new Error("transaction expired before it was confirmed (nothing was spent)");
      }
      await send().catch(() => {});
    }
  }
}

export async function sendInstructions(
  c: Connection,
  feePayer: TransactionSigner,
  instructions: Instruction[],
  opts: { microLamportsPerCu?: bigint; onSigned?: (signature: string) => void } = {},
) {
  const { message, unitsConsumed, size } = await buildMessage(c, feePayer, instructions, opts);
  const tx = await signTransactionMessageWithSigners(message);
  const signature = getSignatureFromTransaction(tx);
  opts.onSigned?.(signature); // signed by the wallet; confirmation follows
  await sendAndConfirm(c, getBase64EncodedWireTransaction(tx), signature, message.lifetimeConstraint.lastValidBlockHeight);
  return { signature, unitsConsumed, size };
}
