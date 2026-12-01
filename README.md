<p align="center">
  <img src=".github/banner.png" alt="leanpad: token launchpad on Solana, with the curve written and proven in Lean 4" width="100%">
</p>

# leanpad

A pump.fun-style token launchpad on Solana whose on-chain program is written in **Lean 4** and
compiled to sBPF v3 by [lean-svm](https://github.com/aeyakovenko/lean-svm).

Live on Solana mainnet: **[useleanpad.xyz](https://useleanpad.xyz)** · program
[`ajnujADvGURve1Vo1uJLcE2X6YLi49aYRJpdrXwpi3D`](https://explorer.solana.com/address/ajnujADvGURve1Vo1uJLcE2X6YLi49aYRJpdrXwpi3D) (verified build).

> **Unaudited.** New code, tested in Agave's runtime (LiteSVM) but not audited. lean-svm itself is
> marked "educational and research purposes only". Use only what you can afford to lose.

## What it does

- Anyone launches a Token-2022 token (name, symbol, image via the metadata extension, no Metaplex).
- **Fixed supply:** 1,000,000,000 tokens (6 decimals), all minted at launch into a vault owned by the
  curve's PDA; the mint authority is then removed. Nobody can ever mint more.
- **The creator keeps no power:** `init` refuses any mint with a mint, freeze, metadata or
  metadata-pointer authority, or any extension other than the metadata pointer and the metadata.
  No admin, no fee, no withdrawal: the curve's SOL leaves only to pay sellers.
- **pump.fun's curve:** virtual reserves of 30 SOL and 1,073,000,000 tokens; 793,100,000 tokens are sold
  at most (about 85 SOL raised); the last buy is clamped to what is left. The remaining 206,900,000 stay
  in the vault.
- **Graduation to [Lean AMM](https://github.com/MidTermDev/lean-amm):** once the curve is sold out, anyone
  can graduate it in one transaction (≈ 0.0125 SOL of rent). Its SOL, wrapped, and everything in its vault
  open a 0%-fee Lean AMM pool (`AMXwyCL9…9n8E`, fixed in the program) at the curve's last price; every
  LP token is burnt, so the liquidity stays in the pool for good; the curve stops trading. The app then
  trades the token on that pool.

## Layout

| Path | What |
|---|---|
| `Launchpad/Program.lean` | the program: `init`, `buy`, `sell`, `graduate` (account layout and instruction formats in its header) |
| `Launchpad/Math.lean` | the curve's formulas and their proofs on unbounded numbers |
| `Launchpad/Verify.lean` | proofs that the program's own `buyStep`/`sellStep` compute those formulas |
| `scripts/Axioms.lean` | prints what each theorem rests on |
| `tests/` | LiteSVM tests (Rust); `tests/fixtures/lean_amm.so` is Lean AMM's mainnet binary (Apache-2.0) |
| `client/` | TypeScript client (@solana/kit): launch, buy, sell, list, quotes, graduation, pool trades; `client/scripts/e2e.ts`, `client/scripts/graduation-e2e.ts` |
| `scripts/deploy.sh` | deploy with Solana CLI 4.x |

## What is proven (Lean's kernel, no `sorry`)

- `Math.buy_keeps_inv`, `Math.sell_keeps_inv`: every buy and sell keeps the invariant: no more than
  the cap sold, and the product of the virtual reserves never below where it started.
- `Math.sell_payable`: under that invariant, selling any tokens that were bought pays **no more than the
  real SOL the curve holds**. So the SOL in the curve always covers selling back every token in circulation.
- `Verify.buyStep_ok`, `Verify.sellStep_ok`: the functions the program actually runs (in lean-svm's
  `SolanaM`, with 64-bit words and 128-bit multiply-divide) return exactly those formulas whenever they
  succeed; `Verify.buy_keeps_inv` and `Verify.sell_keeps_inv` combine the two.
- `Verify.gradStep_ok`: a graduation happens only at sell-out and moves all of the curve's real SOL;
  `Math.sold_out_sol`: at sell-out that is at least 85.005 SOL. `Verify.no_buy_after_grad`,
  `Verify.no_sell_after_grad`: a graduated curve refuses every buy and every sell.

**Not proven, and tested instead:** the account checks, the token and system program calls, and
lean-svm's compilation to sBPF. They rest on lean-svm's `bv_decide` lemmas for its 128-bit math
(`make proofs` lists them).

## Build the program

Needs [elan](https://github.com/leanprover/elan) (Lean 4.36 is picked from `lean-toolchain`).

```sh
make            # lake build (checks every proof) + build/launchpad.so (prints its SHA-256)
make proofs     # what each theorem rests on
```

## Check the deployed program

The build is reproducible: `make` from a fresh clone gives `build/launchpad.so`, 18,936 bytes, SHA-256
`4d585be0caa32d3407fba56ac884bc08c46466faaf65e4c2d5e2795557c511f5`, on macOS and in the Linux image below
(before graduation, 11,256 bytes, `3b486d6e…504f`).
Mainnet runs it at **`ajnujADvGURve1Vo1uJLcE2X6YLi49aYRJpdrXwpi3D`**.

```sh
make onchain    # builds (checking every proof), dumps the mainnet program, compares byte for byte
```

The same check, the way Solscan and the Solana Explorer show a "verified" mark:
[solana-verify](https://github.com/Ellipsis-Labs/solana-verifiable-build) builds the program from this
repository in a Docker image and compares it with the chain. It drives every build through
`cargo build-sbf`, so `verify/` gives it a name for the program and an image in which that command is
`make`, with Lean's official toolchain (`verify/Dockerfile`, published by
`.github/workflows/verify-image.yml`; adapted from [Lean AMM](https://github.com/MidTermDev/lean-amm)):

```sh
solana-verify verify-from-repo --program-id ajnujADvGURve1Vo1uJLcE2X6YLi49aYRJpdrXwpi3D \
  https://github.com/leanpad/lean-launchpad --library-name launchpad --workspace-path verify --arch v3 \
  --base-image ghcr.io/leanpad/lean-launchpad-verify@sha256:1f585b8e11419e86b4e084a13fcf797fcd13c211df58af909f88242aa2d3399d
```

solana-verify's hash (it ignores trailing zero bytes) of both the build and the mainnet program:
`e41a94173a5f57e63091be9a70cad07b98aa5dbe1df91960ca64ba61690c3e1b`.

## Run the tests

Needs Rust (stable).

```sh
make test       # 62 checks in LiteSVM: launch, buy, sell, round trips, sell-out, attacks, random run, and
                # graduation against Lean AMM's mainnet binary (attacks, balances, price, trading after)
```

## Solana CLI

sBPF v3 needs Solana CLI 4.x. To keep it apart from any global install, put it in `tools/` (git-ignored):

```sh
mkdir -p tools && cd tools
curl -sSfL -o agave.tar.bz2 https://github.com/anza-xyz/agave/releases/download/v4.4.2/solana-release-aarch64-apple-darwin.tar.bz2
tar xjf agave.tar.bz2 && mv solana-release agave-4.4.2 && rm agave.tar.bz2   # use the x86_64-unknown-linux-gnu asset on Linux
```

## Keypairs

Keypairs live **outside the repo**, in `~/.config/lean-launchpad/` (mode 600):

```sh
tools/agave-4.4.2/bin/solana-keygen new --no-bip39-passphrase --silent -o ~/.config/lean-launchpad/devnet-deployer.json
tools/agave-4.4.2/bin/solana-keygen new --no-bip39-passphrase --silent -o ~/.config/lean-launchpad/devnet-program.json
```

## Run the client end to end

On a local validator (free, nothing to fund):

```sh
tools/agave-4.4.2/bin/solana-test-validator --reset --ledger tools/ledger \
  --bpf-program $(tools/agave-4.4.2/bin/solana-keygen pubkey ~/.config/lean-launchpad/devnet-program.json) build/launchpad.so
tools/agave-4.4.2/bin/solana airdrop 50 $(tools/agave-4.4.2/bin/solana-keygen pubkey ~/.config/lean-launchpad/devnet-deployer.json) -u localhost
cd client && npm ci
RPC_URL=http://127.0.0.1:8899 EXPLORER_CLUSTER=local \
  PROGRAM_ID=<program address> KEYPAIR=~/.config/lean-launchpad/devnet-deployer.json npm run e2e
npm test   # the quotes against the numbers the program produced in LiteSVM
```

## Deploy

```sh
CLUSTER=devnet DEPLOYER=~/.config/lean-launchpad/devnet-deployer.json \
  PROGRAM_KEYPAIR=~/.config/lean-launchpad/devnet-program.json scripts/deploy.sh
```

The deployer pays the rent and becomes the upgrade authority. Rent is `solana rent <bytes>`: on mainnet
(5,080 lamports per byte at the time of writing) the 11,256-byte program costs about **0.058 SOL**,
reclaimable with `solana program close` while the program is upgradeable. The upload buffer needs the
same again for the length of the deploy; it is refunded when the deploy completes.

Then run the end to end against it: `RPC_URL=https://api.devnet.solana.com PROGRAM_ID=<program address> KEYPAIR=… npm run e2e` (in `client/`). The client confirms over HTTP only (no websockets) and retries rate-limited requests. Every transaction pays a priority fee taken from what recent transactions paid to write the same accounts (20,000 to 2,000,000 micro-lamports per compute unit, so at most ~0.0002 SOL on a launch). The end to end returns what it does not spend: the second trader's SOL and both token accounts' rent go back to `KEYPAIR`, so a run costs only the new launch's accounts and fees (~0.003 SOL on devnet).

### Mainnet runbook

Rehearsed end to end on devnet with the same binary, script and keys layout (program `9Hae7CsRPevoLwDkG8qDX43qgEEorVDiP88QBwD8zurS`).

1. Keys (outside the repo, already made): `~/.config/lean-launchpad/mainnet-deployer.json` pays and becomes the upgrade authority; `mainnet-program.json` fixes the program's address.
2. Fund the deployer with **0.14 SOL**: 0.058 program rent (kept), 0.058 upload buffer (refunded when the deploy ends), a few thousandths for fees and one end-to-end run, and headroom. About 0.075 SOL is left afterwards.
3. Check the binary: `shasum -a 256 build/launchpad.so` must match the one tested (and the one built from the tagged source).
4. Deploy: `CLUSTER=mainnet-beta DEPLOYER=~/.config/lean-launchpad/mainnet-deployer.json PROGRAM_KEYPAIR=~/.config/lean-launchpad/mainnet-program.json scripts/deploy.sh`
5. End to end with small amounts: `RPC_URL=<Helius mainnet URL> PROGRAM_ID=<program> KEYPAIR=~/.config/lean-launchpad/mainnet-deployer.json EXPLORER_CLUSTER=mainnet E2E_BUY_SOL=0.01 npm run e2e` (in `client/`).
6. Vercel environment (Production): `HELIUS_RPC_URL=https://mainnet.helius-rpc.com/?api-key=…`, `NEXT_PUBLIC_CLUSTER=mainnet`, `NEXT_PUBLIC_PROGRAM_ID=<program>`; then `vercel deploy --prod`.
7. Later, a separate decision: keep the upgrade authority, move it to a key that never touches this machine (`solana program set-upgrade-authority`), or make the program immutable (`--final`, irreversible).

## Run the app

`web/` is a Next.js 16 app: **Home** (launches, newest first), **Create** (name, symbol, description,
image, optional first buy, all in one transaction) and **Token** (price, market cap, SOL in the curve,
progress, buy/sell). Wallets: any Wallet Standard wallet (Phantom, Solflare, Backpack…); on Android,
Mobile Wallet Adapter opens the installed wallet app; on iOS outside a wallet, the page offers to open
itself in Phantom or Solflare.

There is no database or indexer. Two kinds of small server routes keep the keys off the browser:
`/api/rpc` forwards only the RPC methods the app needs to Helius (and `getProgramAccounts` only for this
program, cached 5 s); `/api/upload/image` and `/api/upload/metadata` pin to IPFS through Pinata (images
up to 1 MB, checked by content; a best-effort per-IP limit of 10 a minute). The browser confirms
transactions over HTTP only, so no websocket is needed.

```sh
npm install                      # at the repo root (npm workspaces: client, web)
cp web/.env.example web/.env.local   # then fill in HELIUS_RPC_URL and PINATA_JWT
npm run dev -w web               # http://localhost:3000
npm run build -w web
```

For tests without a wallet extension, `NEXT_PUBLIC_TEST_WALLET=1 npm run dev -w web` adds a **devnet-only,
development-only** test wallet with a throwaway keypair kept in the browser (its address is logged to the
console; fund it with `solana transfer`). It never loads in a production build.

### Deploy on Vercel

Deployed from the command line (no GitHub integration, so nothing is posted to the repo). Once:

```sh
vercel link --project lean-launchpad          # a project with Root Directory "web", framework Next.js
printf '%s' "<value>" | vercel env add HELIUS_RPC_URL production   # and PINATA_JWT, NEXT_PUBLIC_PINATA_GATEWAY,
                                                                    # NEXT_PUBLIC_PROGRAM_ID, NEXT_PUBLIC_CLUSTER
```

Then, from the repo root, after committing and pushing (the live site should match the public repo):

```sh
vercel deploy --prod
```

`.vercelignore` keeps secrets and local tools out of the upload. Never prefix the Helius URL or the Pinata
JWT with `NEXT_PUBLIC_`. `patch-package` is a dependency of `web` because Vercel installs only that
workspace.

## Security notes

An independent review (program, proofs, client, web app) found no way to take SOL or tokens from a
curve, keep creator powers, or break solvency. What remains, by design or for you to decide:

- **Upgrade authority.** While the program is upgradeable, its upgrade key could replace it (curves and
  vaults included). The site's footer shows the live status. Make it immutable once mainnet testing
  is done: `solana program set-upgrade-authority <PROGRAM> --final` (irreversible).
- **RPC proxy.** Same-site browsers only (JSON content type, Origin and Sec-Fetch-Site checked), a method
  allowlist, transactions only of this program, a per-IP limit per instance. A script that forges headers
  can still use it within those limits: add a rate-limit rule in Vercel's firewall and a usage alert in Helius.
- **Uploads.** Same-site only, 6 a minute per IP, images checked by content. Scope the Pinata key to
  pinning only.
- **Metadata.** Only IPFS content is shown (immutable, fetched from your gateway), so a token cannot track
  visitors or change its description after launch. The CSP enforces it in the browser too.
- **Chart.** Built from the last 300 transactions that mention a curve; only this program's buy and sell
  instructions count. Someone could crowd that window with spam transactions (display only).
- **Dust.** A remainder too small to be worth one lamport (under ~0.036 tokens) cannot be sold.
- **Launches made outside the app** with a non-canonical PDA bump are hidden (the app could not trade them).
