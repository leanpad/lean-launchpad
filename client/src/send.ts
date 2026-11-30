// Build, simulate, sign and send one version-0 transaction (every wallet signs v0). The compute limit
// is what the simulation used plus 20%, so nothing is guessed and the priority fee is not overpaid.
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

export async function buildMessage(c: Connection, feePayer: TransactionSigner, instructions: Instruction[], opts: { microLamportsPerCu?: bigint } = {}) {
  const { value: blockhash } = await c.rpc.getLatestBlockhash({ commitment: "confirmed" }).send();
  const base = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(feePayer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m),
    (m) => appendTransactionMessageInstructions(instructions, m),
    (m) => setTransactionMessageComputeUnitLimit(1_400_000, m),
    (m) => (opts.microLamportsPerCu ? setTransactionMessageComputeUnitPrice(opts.microLamportsPerCu, m) : m),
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
