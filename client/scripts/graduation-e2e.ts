// Graduation end to end, with the client exactly as the app uses it: a launch, buyers until it sells
// out, the graduation in one transaction (`buildGraduation`), then a buy and a sell on the Lean AMM
// pool (`ammTradeInstructions`) and the pool's trades read back (`fetchPoolTrades`).
//
// Lean AMM's address is fixed in the program (mainnet), so this runs on a local validator with Lean AMM
// cloned from mainnet:
//
//   solana-test-validator --reset --ledger tools/ledger-grad \
//     --clone-upgradeable-program AMXwyCL9aEBrbEWdMEi1ro89VCwPhNrQPdeRkGCf9n8E --url mainnet-beta \
//     --bpf-program <program address> build/launchpad.so
//   RPC_URL=http://127.0.0.1:8899 PROGRAM_ID=<program address> KEYPAIR=… npm run graduation-e2e
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { address, createKeyPairSignerFromBytes, generateKeyPairSigner, lamports as sol } from "@solana/kit";
import {
  CAP,
  NATIVE_MINT,
  TOTAL,
  ammTradeInstructions,
  buildGraduation,
  buildLaunch,
  buy,
  createAtaIdempotent,
  createConnection,
  fetchCurve,
  fetchPool,
  fetchPoolTrades,
  fetchTokenBalance,
  findAta,
  findPoolForMint,
  quoteAmm,
  quoteBuy,
  sendInstructions,
} from "../src/index";

const env = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`${k} is not set`);
  return v;
};
const c = createConnection(env("RPC_URL"));
const PROGRAM = address(env("PROGRAM_ID"));
const SOL = 1_000_000_000n;
function check(cond: boolean, what: string) {
  if (!cond) throw new Error(`FAILED: ${what}`);
  console.log(`  ok  ${what}`);
}

async function main() {
  const creator = await createKeyPairSignerFromBytes(new Uint8Array(JSON.parse(readFileSync(env("KEYPAIR").replace(/^~/, homedir()), "utf8"))));
  console.log(`cluster ${new URL(env("RPC_URL")).host}\nprogram ${PROGRAM}`);
  await c.rpc.requestAirdrop(creator.address, sol(500n * SOL)).send();
  await new Promise((r) => setTimeout(r, 1500));

  const L = await buildLaunch(c.rpc, { program: PROGRAM, creator, name: "Graduation Test", symbol: "GRAD", uri: "https://example.com/g.json" });
  await sendInstructions(c, creator, L.instructions);
  console.log(`launch ${L.accounts.mint}`);

  // buyers until it sells out
  const ata = await findAta(creator.address, L.accounts.mint);
  await sendInstructions(c, creator, [createAtaIdempotent(creator, ata, creator.address, L.accounts.mint)]);
  let cv = (await fetchCurve(c.rpc, PROGRAM, L.accounts.curve))!;
  const q = quoteBuy(cv, 100n * SOL);
  await sendInstructions(c, creator, [buy(PROGRAM, L.accounts, creator, ata, 100n * SOL, q.out)]);
  cv = (await fetchCurve(c.rpc, PROGRAM, L.accounts.curve))!;
  check(cv.sold === CAP && !cv.graduated, `sold out: ${Number(cv.realSol) / 1e9} SOL in the curve`);
  if (process.env.SELL_OUT_ONLY) {
    console.log(`left sold out, not graduated: ${L.accounts.mint}`);
    process.exit(0);
  }

  // the graduation, in one transaction, by someone who is neither the creator nor a buyer
  const cranker = await generateKeyPairSigner();
  await c.rpc.requestAirdrop(cranker.address, sol(SOL)).send();
  await new Promise((r) => setTimeout(r, 1500));
  const G = await buildGraduation(c.rpc, PROGRAM, cv, cranker);
  const before = (await c.rpc.getBalance(cranker.address, { commitment: "confirmed" }).send()).value;
  const r = await sendInstructions(c, cranker, G.instructions);
  const paid = before - (await c.rpc.getBalance(cranker.address, { commitment: "confirmed" }).send()).value;
  console.log(`graduation: ${r.size} bytes, ${r.unitsConsumed} CU, the cranker paid ${Number(paid) / 1e9} SOL`);
  const after = (await fetchCurve(c.rpc, PROGRAM, L.accounts.curve))!;
  check(after.graduated && after.realSol === 0n, "the curve is graduated, its SOL gone");
  const p = (await fetchPool(c.rpc, G.pool))!;
  check(p.mintA === L.accounts.mint && p.mintB === NATIVE_MINT && p.fee === 0, "a 0%-fee pool of the token and SOL");
  check(p.resB === cv.realSol && p.resA === TOTAL - CAP, `the pool holds all ${Number(p.resB) / 1e9} SOL and ${Number(p.resA) / 1e12}M tokens`);
  const found = await findPoolForMint(c.rpc, L.accounts.mint);
  check(found?.address === G.pool, "findPoolForMint finds it");

  // a buy and a sell on the pool, SOL wrapped and unwrapped in the same transaction
  const trader = await generateKeyPairSigner();
  await c.rpc.requestAirdrop(trader.address, sol(5n * SOL)).send();
  await new Promise((r) => setTimeout(r, 1500));
  const want = quoteAmm(p.resB, p.resA, SOL, p.fee);
  await sendInstructions(c, trader, await ammTradeInstructions(trader, p, true, SOL, want));
  const tAta = await findAta(trader.address, L.accounts.mint);
  const got = await fetchTokenBalance(c.rpc, tAta);
  check(got === want, `bought ${Number(got) / 1e12}M tokens for 1 SOL on the pool, as quoted`);
  const p2 = (await fetchPool(c.rpc, G.pool))!;
  const half = got / 2n;
  const wantSol = quoteAmm(p2.resA, p2.resB, half, p2.fee);
  const solBefore = (await c.rpc.getBalance(trader.address, { commitment: "confirmed" }).send()).value;
  await sendInstructions(c, trader, await ammTradeInstructions(trader, p2, false, half, wantSol));
  const solAfter = (await c.rpc.getBalance(trader.address, { commitment: "confirmed" }).send()).value;
  check(solAfter - solBefore > wantSol - 100_000n && solAfter - solBefore <= wantSol, `sold half back for ${Number(wantSol) / 1e9} SOL, unwrapped (less fees)`);

  const trades = await fetchPoolTrades(c.rpc, p2);
  check(trades.length === 2 && trades[0].side === "sell" && trades[1].side === "buy", "the pool's trades read back: a buy, then a sell");
  check(trades[1].sol === SOL && trades[1].tokens === want, "the buy's amounts are what moved");
  console.log("\ngraduation end to end: all checks passed");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  if (e?.logs) console.error(e.logs.join("\n"));
  process.exit(1);
});
