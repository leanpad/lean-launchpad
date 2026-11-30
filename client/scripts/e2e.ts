// End to end against a cluster: launch (with a first buy), a second trader buys and sells, everyone
// sells everything back, and the launch is found by listing the program's curves. Every amount is
// compared with the quote the client computed before sending.
//
//   RPC_URL=… PROGRAM_ID=… KEYPAIR=~/.config/lean-launchpad/devnet-deployer.json npm run e2e
//
// KEYPAIR pays for everything and is the creator; it is read from a file outside the repo and never printed.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import {
  address,
  createKeyPairSignerFromBytes,
  generateKeyPairSigner,
  AccountRole,
  type Address,
  type Instruction,
  type TransactionSigner,
} from "@solana/kit";
import {
  SYSTEM_PROGRAM,
  TOKEN_2022,
  TOTAL,
  buildLaunch,
  createConnection,
  buy,
  createAtaIdempotent,
  fetchCurve,
  fetchMetadata,
  fetchTokenBalance,
  findAta,
  listCurves,
  quoteBuy,
  quoteSell,
  sell,
  sendInstructions,
  type Connection,
  type Curve,
} from "../src/index";

const env = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`set ${k}`);
  return v;
};
const RPC_URL = env("RPC_URL");
const PROGRAM = address(env("PROGRAM_ID"));
const KEYPAIR = env("KEYPAIR").replace(/^~/, homedir());
const EXPLORER = process.env.EXPLORER_CLUSTER ?? "devnet";
const SOL = 1_000_000_000n;
// what the second trader buys (it is funded with twice this, and everything left is returned at the end);
// keep it small on mainnet, e.g. E2E_BUY_SOL=0.01
const BUY = BigInt(Math.round(Number(process.env.E2E_BUY_SOL ?? "0.05") * 1e9));

const c: Connection = createConnection(RPC_URL);
const link = (sig: string) =>
  EXPLORER === "local" ? sig : `https://explorer.solana.com/tx/${sig}${EXPLORER === "mainnet" ? "" : `?cluster=${EXPLORER}`}`;
const sol = (l: bigint) => (Number(l) / 1e9).toFixed(6);

function check(cond: boolean, what: string) {
  if (!cond) throw new Error(`FAILED: ${what}`);
  console.log(`  ok  ${what}`);
}

/** Token-2022 CloseAccount (an empty token account's rent goes to `to`). */
function closeTokenAccount(owner: TransactionSigner, account: Address, to: Address): Instruction {
  return {
    programAddress: TOKEN_2022,
    accounts: [
      { address: account, role: AccountRole.WRITABLE },
      { address: to, role: AccountRole.WRITABLE },
      { address: owner.address, role: AccountRole.READONLY_SIGNER, signer: owner } as never,
    ],
    data: new Uint8Array([9]),
  };
}

function transfer(from: TransactionSigner, to: Address, lamports: bigint): Instruction {
  const data = new Uint8Array(12);
  const dv = new DataView(data.buffer);
  dv.setUint32(0, 2, true);
  dv.setBigUint64(4, lamports, true);
  return {
    programAddress: SYSTEM_PROGRAM,
    accounts: [
      { address: from.address, role: AccountRole.WRITABLE_SIGNER, signer: from } as never,
      { address: to, role: AccountRole.WRITABLE },
    ],
    data,
  };
}

/** The fee a confirmed transaction was charged (base fee plus priority fee), read from the chain. */
async function feeOf(sig: string): Promise<bigint> {
  for (let i = 0; i < 20; i++) {
    const tx = await c.rpc.getTransaction(sig as never, { commitment: "confirmed", maxSupportedTransactionVersion: 0, encoding: "json" }).send();
    if (tx?.meta) return BigInt(tx.meta.fee);
    await new Promise((res) => setTimeout(res, 1000));
  }
  throw new Error(`transaction ${sig} not found`);
}
const balance = async (a: Address) => (await c.rpc.getBalance(a, { commitment: "confirmed" }).send()).value;
const state = async (at: Address) => {
  const cv = await fetchCurve(c.rpc, PROGRAM, at);
  if (!cv) throw new Error("curve not found");
  return cv;
};

async function main() {
  const creator = await createKeyPairSignerFromBytes(new Uint8Array(JSON.parse(readFileSync(KEYPAIR, "utf8"))));
  console.log(`cluster ${new URL(RPC_URL).host}\nprogram ${PROGRAM}\ncreator ${creator.address} (${sol(await balance(creator.address))} SOL)`);

  // 1. launch, with the creator's first buy of 0.01 SOL, in one transaction
  const L = await buildLaunch(c.rpc, {
    program: PROGRAM,
    creator,
    name: "Lean Launchpad Test",
    symbol: "LLT",
    uri: "https://example.com/lean-launchpad-test.json",
    firstBuyLamports: SOL / 100n,
  });
  const r1 = await sendInstructions(c, creator, L.instructions);
  console.log(`launch ${L.accounts.mint} (curve ${L.accounts.curve}): ${r1.size} bytes, ${r1.unitsConsumed} CU\n  ${link(r1.signature)}`);
  let cv: Curve = await state(L.accounts.curve);
  const creatorAta = await findAta(creator.address, L.accounts.mint);
  check(cv.realSol === L.firstBuy!.cost && cv.sold === L.firstBuy!.out, "curve state after the launch is the first buy's quote");
  check((await fetchTokenBalance(c.rpc, creatorAta)) === L.firstBuy!.out, "the creator holds exactly the quoted tokens");
  check((await fetchTokenBalance(c.rpc, L.accounts.vault)) === TOTAL - cv.sold, "the vault holds the rest of the supply");
  check(cv.createdAt > 1_600_000_000, `createdAt is a real time (${new Date(cv.createdAt * 1000).toISOString()})`);

  // 2. a second trader, funded by the creator, buys BUY
  const trader = await generateKeyPairSigner();
  const tAta = await findAta(trader.address, L.accounts.mint);
  await sendInstructions(c, creator, [transfer(creator, trader.address, BUY * 2n)]);
  const q = quoteBuy(cv, BUY);
  const before = await balance(trader.address);
  const r2 = await sendInstructions(c, trader, [
    createAtaIdempotent(trader, tAta, trader.address, L.accounts.mint),
    buy(PROGRAM, L.accounts, trader, tAta, BUY, q.out),
  ]);
  console.log(`buy ${sol(BUY)} SOL: ${r2.unitsConsumed} CU\n  ${link(r2.signature)}`);
  check((await fetchTokenBalance(c.rpc, tAta)) === q.out, `the trader got exactly the quoted ${q.out} base units`);
  const paid = before - (await balance(trader.address));
  check(paid >= q.cost && paid - q.cost < SOL / 100n, `the trader paid the quote plus fees and token-account rent (${sol(paid)} SOL)`);

  // 3. the trader sells half, then the rest
  cv = await state(L.accounts.curve);
  const half = q.out / 2n;
  const pay = quoteSell(cv, half);
  let lam = await balance(trader.address);
  const r3 = await sendInstructions(c, trader, [sell(PROGRAM, L.accounts, trader, tAta, half, pay)]);
  console.log(`sell half: ${r3.unitsConsumed} CU\n  ${link(r3.signature)}`);
  const got = (await balance(trader.address)) - lam;
  const fee3 = await feeOf(r3.signature);
  check(got + fee3 === pay, `the trader received exactly the quoted ${pay} lamports (less the ${fee3} lamport fee, priority fee included)`);

  cv = await state(L.accounts.curve);
  const rest = q.out - half;
  const payRest = quoteSell(cv, rest);
  await sendInstructions(c, trader, [sell(PROGRAM, L.accounts, trader, tAta, rest, payRest)]);
  check((await fetchTokenBalance(c.rpc, tAta)) === 0n, "the trader sold everything back");

  // 4. the creator sells everything back
  cv = await state(L.accounts.curve);
  const mine = await fetchTokenBalance(c.rpc, creatorAta);
  const payMine = quoteSell(cv, mine);
  lam = await balance(creator.address);
  const r4 = await sendInstructions(c, creator, [sell(PROGRAM, L.accounts, creator, creatorAta, mine, payMine)]);
  console.log(`creator sells all: ${r4.unitsConsumed} CU\n  ${link(r4.signature)}`);
  cv = await state(L.accounts.curve);
  check(cv.sold === 0n, "nothing is in circulation any more");
  check(cv.realSol < 10n, `the curve keeps only rounding (${cv.realSol} lamports)`);
  const rent = await c.rpc.getMinimumBalanceForRentExemption(104n).send();
  check(cv.lamports === rent + cv.realSol, "the curve's lamports are its rent plus its real SOL");
  check((await fetchTokenBalance(c.rpc, L.accounts.vault)) === TOTAL, "the whole supply is back in the vault");

  // 5. the launch is listed, with its metadata
  const all = await listCurves(c.rpc, PROGRAM);
  const found = all.find((x) => x.address === L.accounts.curve);
  check(!!found, `listCurves finds the launch among ${all.length}`);
  const [md] = await fetchMetadata(c.rpc, [L.accounts.mint]);
  check(md?.name === "Lean Launchpad Test" && md?.symbol === "LLT", `its metadata reads back: ${md?.name} (${md?.symbol})`);

  // 6. a sell of tokens nobody holds is refused in simulation, before anything is signed
  try {
    await sendInstructions(c, trader, [sell(PROGRAM, L.accounts, trader, tAta, 1n, 0n)]);
    check(false, "an empty sell must be refused");
  } catch (e) {
    check(String(e).includes("simulation failed"), "an empty sell is refused in simulation");
  }
  // 7. clean up: the empty token accounts' rent and the trader's SOL go back to the creator
  await sendInstructions(c, creator, [closeTokenAccount(creator, creatorAta, creator.address)]);
  await sendInstructions(c, trader, [closeTokenAccount(trader, tAta, creator.address)]);
  const left = await balance(trader.address);
  // no priority fee here, so the fee is exactly the 5000-lamport base fee and the account ends empty
  if (left > 5000n) await sendInstructions(c, trader, [transfer(trader, creator.address, left - 5000n)], { microLamportsPerCu: 0n });
  check((await balance(trader.address)) === 0n, "the trader's SOL and both token accounts' rent went back to the creator");

  console.log(`\nend to end: all checks passed. Creator balance ${sol(await balance(creator.address))} SOL`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  if (e?.logs) console.error(e.logs.join("\n"));
  process.exit(1);
});
