import LeanSVM

/-!
# Lean Launchpad: the program

A pump-style bonding curve for one Token-2022 token per launch, compiled to sBPF v3 by lean-svm.
Starts from lean-svm's `Examples/BondingCurve.lean` (Anatoly Yakovenko, Apache-2.0); account and
PDA checks follow Lean AMM's `LeanAmm/Program.lean` (MidTermDev, Apache-2.0).

* **Fixed supply.** The whole supply (1,000,000,000 tokens, 6 decimals) is minted once, into a vault
  owned by the curve's authority, before `init`, and the mint has no mint authority left. The program
  never mints or burns: a buy moves tokens out of the vault, a sell moves them back.
* **The creator keeps no power.** `init` refuses any mint with a mint authority, a freeze authority,
  a metadata or metadata-pointer authority, or any extension other than the metadata pointer and the
  metadata, and any vault it does not own. The curve has no admin, no fee and no withdrawal: its SOL
  leaves only to pay a seller.
* **pump.fun's curve.** Virtual reserves of 30 SOL and 1,073,000,000 tokens; 793,100,000 tokens are
  sold at most (the last buy takes what is left, at its price); the other 206,900,000 stay in the vault.
* **Graduation to Lean AMM.** Once all 793,100,000 are sold, anyone may graduate the curve: its SOL
  (wrapped) and everything in its vault open a 0%-fee pool of Lean AMM (`AMXwyCL9…9n8E`, fixed here), at
  the curve's last price; every LP token is burnt, so the liquidity stays in the pool for good; and the
  curve stops trading.

## Accounts and instructions

Curve account (104 bytes, owned by the program; created by the launcher as a new keypair):

    [0..8]    magic "LNCHCRV1"
    [8]       bump of the authority ["curv", curve, bump]
    [9]       graduated: 1 once the curve's liquidity is in its Lean AMM pool
    [16..48]  mint                  [48..80]  vault
    [80..88]  realSol: lamports paid in and not paid back (0 once graduated)
    [88..96]  sold: tokens out of the vault and not sold back
    [96..104] createdAt: unix timestamp of `init`

    0 Init      [0, bump]
                curve (W,S), authority (W), mint, vault, system program, Token-2022
    1 Buy       [1, maxLamports u64, minTokens u64]
                buyer (W,S), curve (W), authority, mint, vault (W), buyer's token account (W),
                system program, Token-2022
    2 Sell      [2, tokens u64, minLamports u64]
                seller (W,S), curve (W), mint, vault (W), seller's token account (W), Token-2022
    3 Graduate  [3, bump of the pool's authority]
                pool (W,S), pool's authority (W), curve (W), authority (W), mint, native mint,
                pool's vault of the mint (W), pool's vault of SOL (W), LP mint (W), vault (W),
                authority's wrapped SOL (W), authority's LP account (W),
                system program, SPL Token, Token-2022, Lean AMM

Before `Graduate`, whoever graduates the curve creates (any transaction): the pool account (256 bytes,
owned by Lean AMM, a new keypair that signs `Graduate`), an SPL Token LP mint whose mint authority is
the pool's authority, the pool's two vaults (token accounts of the pool's authority), and two SPL Token
accounts of the curve's authority: one of the native mint, one of the LP mint. Lean AMM checks the
pool's accounts when the pool opens; this program checks its own.
-/

open LeanSVM
open LeanSVM.Math
open LeanSVM.CPI

namespace Launchpad

/-- "LNCHCRV1", little-endian. -/
abbrev magic : UInt64 := 0x3156524348434e4c
/-- "curv": the first seed of a curve's authority. -/
abbrev tagCurv : UInt32 := 0x76727563

abbrev offMagic   : UInt64 := 0
abbrev offBump    : UInt64 := 8
abbrev offGrad    : UInt64 := 9
abbrev offMint    : UInt64 := 16
abbrev offVault   : UInt64 := 48
abbrev offReal    : UInt64 := 80
abbrev offSold    : UInt64 := 88
abbrev offCreated : UInt64 := 96
abbrev curveSize  : UInt64 := 104

/-- The curve's numbers (see `Launchpad.Math`). -/
abbrev kV0    : UInt64 := 30000000000
abbrev kT0    : UInt64 := 1073000000000000
abbrev kCap   : UInt64 := 793100000000000
abbrev kTotal : UInt64 := 1000000000000000
abbrev kDecimals : UInt8 := 6

/-- The graduated pool's fee, in hundredths of a percent: none. -/
abbrev kPoolFee : UInt16 := 0

/-- Lean AMM on mainnet, `AMXwyCL9aEBrbEWdMEi1ro89VCwPhNrQPdeRkGCf9n8E`, as four little-endian words. -/
abbrev AMM_W0 : UInt64 := 0xc93280a68ecafb8a
abbrev AMM_W1 : UInt64 := 0x8d1d6d4f309a76a5
abbrev AMM_W2 : UInt64 := 0x764754f54960b417
abbrev AMM_W3 : UInt64 := 0xb78b248da56fba5a
/-- The native mint (wrapped SOL), `So11111111111111111111111111111111111111112`. -/
abbrev NATIVE_W0 : UInt64 := 0x8481abfe57889b06
abbrev NATIVE_W1 : UInt64 := 0x35c01846637f68fb
abbrev NATIVE_W2 : UInt64 := 0x553beb1adc39c4da
abbrev NATIVE_W3 : UInt64 := 0x100000000f0a098

/-! ## Checks -/

/-- The next account, which must be a full, distinct one. -/
@[noinline] def nextDistinct (acc : AccountView) : SolanaM AccountView := do
  let next ← AccountView.nextCursor acc
  AccountView.requireNonDup next
  return next

/-- Pin `tokProg` to Token-2022 (`TokenzQd…`). -/
@[noinline] def checkToken2022 (tokProg : AccountView) : SolanaM Unit := do
  let k := AccountView.keyPtr tokProg
  let w0 ← loadU64 k 0
  let w1 ← loadU64 k 8
  let w2 ← loadU64 k 16
  let w3 ← loadU64 k 24
  SolanaM.require (w0 == TOKEN_2022_W0 && w1 == TOKEN_2022_W1 &&
                   w2 == TOKEN_2022_W2 && w3 == TOKEN_2022_W3) Err.incorrectProgramId

/-- Are the 32 bytes at `p` all zero (an absent optional key)? -/
@[noinline] def isZero32 (p : Ptr) : SolanaM Bool := do
  let w0 ← loadU64 p 0
  let w1 ← loadU64 p 8
  let w2 ← loadU64 p 16
  let w3 ← loadU64 p 24
  return (w0 ||| w1 ||| w2 ||| w3) == 0

/-- The launch's mint: a Token-2022 mint of `kTotal` tokens with 6 decimals, no mint authority, no
freeze authority, and exactly two extensions, in the order Token-2022 writes them: a metadata pointer
(type 18) to the mint itself with no authority, then the metadata (type 19) with no update authority.
The metadata ends the account. -/
@[noinline] def checkMint (mint tokProg : AccountView) : SolanaM Unit := do
  SolanaM.require (← pubkeyEq (AccountView.ownerPtr mint) (AccountView.keyPtr tokProg)) Err.illegalOwner
  let len ← AccountView.dataLen mint
  SolanaM.require (len >= 302) Err.invalidAccountData
  let d := AccountView.dataPtr mint
  let key := AccountView.keyPtr mint
  SolanaM.require ((← loadU32 d 0) == 0) Err.invalidAccountData            -- no mint authority
  SolanaM.require ((← loadU64 d 36) == kTotal) Err.invalidAccountData      -- the whole supply
  SolanaM.require ((← loadU8 d 44) == kDecimals) Err.invalidAccountData
  SolanaM.require ((← loadU8 d 45) == 1) Err.uninitializedAccount
  SolanaM.require ((← loadU32 d 46) == 0) Err.invalidAccountData           -- no freeze authority
  SolanaM.require ((← loadU8 d 165) == 1) Err.invalidAccountData           -- a mint
  -- metadata pointer: no authority, pointing at the mint
  SolanaM.require ((← loadU16 d 166) == 18 && (← loadU16 d 168) == 64) Err.invalidAccountData
  SolanaM.require (← isZero32 (d + 170)) Err.invalidAccountData
  SolanaM.require (← pubkeyEq (d + 202) key) Err.invalidAccountData
  -- metadata: no update authority, of this mint, and nothing after it
  SolanaM.require ((← loadU16 d 234) == 19) Err.invalidAccountData
  let mlen := (← loadU16 d 236).toUInt64
  SolanaM.require (mlen >= 64 && 238 + mlen == len) Err.invalidAccountData
  SolanaM.require (← isZero32 (d + 238)) Err.invalidAccountData
  SolanaM.require (← pubkeyEq (d + 270) key) Err.invalidAccountData

/-- The vault: a Token-2022 account of `mint` belonging to `auth`, holding the whole supply, with no
delegate and no close authority, not frozen. -/
@[noinline] def checkVault (vault mint tokProg auth : AccountView) : SolanaM Unit := do
  SolanaM.require (← pubkeyEq (AccountView.ownerPtr vault) (AccountView.keyPtr tokProg)) Err.illegalOwner
  SolanaM.require ((← AccountView.dataLen vault) >= 165) Err.invalidAccountData
  let d := AccountView.dataPtr vault
  SolanaM.require (← pubkeyEq d (AccountView.keyPtr mint)) Err.invalidAccountData
  SolanaM.require (← pubkeyEq (d + 32) (AccountView.keyPtr auth)) Err.invalidAccountData
  SolanaM.require ((← loadU64 d 64) == kTotal) Err.invalidAccountData
  SolanaM.require ((← loadU32 d 72) == 0) Err.invalidAccountData
  SolanaM.require ((← loadU8 d 108) == 1) Err.invalidAccountData
  SolanaM.require ((← loadU32 d 129) == 0) Err.invalidAccountData

/-- An initialized curve of this program's. -/
@[noinline] def checkCurve (curve : AccountView) (progId : Ptr) : SolanaM Unit := do
  SolanaM.require (← AccountView.isWritable curve) Err.invalidAccountData
  SolanaM.require (← pubkeyEq (AccountView.ownerPtr curve) progId) Err.illegalOwner
  SolanaM.require ((← AccountView.dataLen curve) == curveSize) Err.invalidAccountData
  SolanaM.require ((← loadU64 (AccountView.dataPtr curve) offMagic) == magic) Err.uninitializedAccount

/-- That `acc` is the account the curve recorded at `off`. -/
@[noinline] def requireRecorded (curve acc : AccountView) (off : UInt64) : SolanaM Unit := do
  SolanaM.require (← pubkeyEq (AccountView.dataPtr curve + off) (AccountView.keyPtr acc)) Err.invalidAccountData

/-- Is `acc`'s address the four words `w0..w3`? -/
@[noinline] def keyIs (acc : AccountView) (w0 w1 w2 w3 : UInt64) : SolanaM Bool := do
  let k := AccountView.keyPtr acc
  return (← loadU64 k 0) == w0 && (← loadU64 k 8) == w1 && (← loadU64 k 16) == w2 && (← loadU64 k 24) == w3

/-- An SPL Token account of `mint` belonging to `owner` (the curve's authority), initialized. Funds sent
to it can only move with the authority's signature, which only this program can give. -/
@[noinline] def checkOwnedTokenAccount (acc tokProg mint owner : AccountView) : SolanaM Unit := do
  SolanaM.require (← pubkeyEq (AccountView.ownerPtr acc) (AccountView.keyPtr tokProg)) Err.illegalOwner
  SolanaM.require ((← AccountView.dataLen acc) == 165) Err.invalidAccountData
  let d := AccountView.dataPtr acc
  SolanaM.require (← pubkeyEq d (AccountView.keyPtr mint)) Err.invalidAccountData
  SolanaM.require (← pubkeyEq (d + 32) (AccountView.keyPtr owner)) Err.invalidAccountData
  SolanaM.require ((← loadU8 d 108) == 1) Err.invalidAccountData

/-! ## The arithmetic of each instruction

`Launchpad.Verify` proves, of these functions as lean-svm runs them, that whenever one succeeds its
results are the formulas of `Launchpad.Math`, which keep the curve's invariant. -/

/-- A buy of at most `maxIn` lamports at state `R` (real SOL), `S` (sold): `(cost, tokens out)`. -/
def buyStep (R S maxIn minOut : UInt64) : SolanaM (UInt64 × UInt64) := do
  SolanaM.require (maxIn > 0 && S < kCap) Err.invalidArgument
  let vSol ← checkedAdd64 kV0 R
  let total ← checkedAdd64 vSol maxIn
  let out ← mulDiv64 maxIn (kT0 - S) total
  if out <= kCap - S then
    SolanaM.require (out > 0 && out >= minOut) Err.invalidArgument
    return (maxIn, out)
  else
    -- the last tokens: exactly what is left, for what they cost, rounded up
    let cost ← mulDiv64Ceil (kCap - S) vSol (kT0 - kCap)
    SolanaM.require (cost <= maxIn && kCap - S >= minOut) Err.invalidArgument
    return (cost, kCap - S)

/-- A sell of `t` tokens at state `R`, `S`: the lamports it pays. -/
def sellStep (R S t minOut : UInt64) : SolanaM UInt64 := do
  SolanaM.require (t > 0 && t <= S && S <= kCap) Err.invalidArgument
  let vSol ← checkedAdd64 kV0 R
  let denom ← checkedAdd64 (kT0 - S) t
  let out ← mulDiv64 t vSol denom
  SolanaM.require (out > 0 && out >= minOut && out <= R) Err.insufficientFunds
  return out

/-- A graduation at state `R`, `S` with `t` tokens in the vault: the lamports it moves to the pool. Only
once every token the curve sells is sold, and then all of the curve's real SOL. The tokens are all the
vault holds (`t`, whatever else was sent to it), so nothing can block a graduation. -/
def gradStep (R S t : UInt64) : SolanaM UInt64 := do
  SolanaM.require (S == kCap && R > 0 && t > 0) Err.invalidArgument
  return R

/-! ## Instructions -/

@[noinline] def init (a0 : AccountView) (progId ixPtr : Ptr) (ixLen : UInt64) : SolanaM Unit := do
  SolanaM.require (ixLen >= 2) Err.invalidInstructionData
  let curve := a0
  AccountView.requireNonDup curve
  let auth ← nextDistinct curve
  let mint ← nextDistinct auth
  let vault ← nextDistinct mint
  let sysProg ← nextDistinct vault
  let tokProg ← nextDistinct sysProg
  SolanaM.require (← AccountView.isSigner curve) Err.missingRequiredSignature
  SolanaM.require (← AccountView.isWritable curve) Err.invalidAccountData
  SolanaM.require (← pubkeyEq (AccountView.ownerPtr curve) progId) Err.illegalOwner
  SolanaM.require ((← AccountView.dataLen curve) == curveSize) Err.invalidAccountData
  SolanaM.require ((← loadU64 (AccountView.dataPtr curve) offMagic) == 0) Err.accountAlreadyInitialized
  checkSystemProg sysProg
  checkToken2022 tokProg
  let bump ← loadU8 ixPtr 1
  -- the authority is the curve's: this program can sign for it, which a zero-byte allocation proves
  systemAllocateSigned sysProg auth 0 tagCurv (AccountView.keyPtr curve) bump
  checkMint mint tokProg
  checkVault vault mint tokProg auth
  let clk ← stackAlloc 40
  let rc ← getClock clk
  SolanaM.require (rc == 0) Err.unsupportedSysvar
  let now ← loadU64 clk 32
  let d := AccountView.dataPtr curve
  zeroWords d 0 (curveSize >>> 3)
  storeU64 d offMagic magic
  storeU8 d offBump bump
  pubkeyCopy (d + offMint) (AccountView.keyPtr mint)
  pubkeyCopy (d + offVault) (AccountView.keyPtr vault)
  storeU64 d offCreated now

@[noinline] def buy (a0 : AccountView) (progId ixPtr : Ptr) (ixLen : UInt64) : SolanaM Unit := do
  SolanaM.require (ixLen >= 17) Err.invalidInstructionData
  let buyer := a0
  AccountView.requireNonDup buyer
  let curve ← nextDistinct buyer
  let auth ← nextDistinct curve
  let mint ← nextDistinct auth
  let vault ← nextDistinct mint
  let buyerAta ← nextDistinct vault
  let sysProg ← nextDistinct buyerAta
  let tokProg ← nextDistinct sysProg
  SolanaM.require (← AccountView.isSigner buyer) Err.missingRequiredSignature
  checkCurve curve progId
  requireRecorded curve mint offMint
  requireRecorded curve vault offVault
  checkSystemProg sysProg
  checkToken2022 tokProg
  let maxIn ← loadU64 ixPtr 1
  let minOut ← loadU64 ixPtr 9
  let d := AccountView.dataPtr curve
  SolanaM.require ((← loadU8 d offGrad) == 0) Err.invalidAccountData -- graduated: it trades on Lean AMM
  let realSol ← loadU64 d offReal
  let sold ← loadU64 d offSold
  let (cost, out) ← buyStep realSol sold maxIn minOut
  systemTransfer sysProg buyer curve cost
  let bump ← loadU8 d offBump
  tokenTransferCheckedSigned tokProg vault mint buyerAta auth out kDecimals tagCurv (AccountView.keyPtr curve) bump
  storeU64 d offReal (← checkedAdd64 realSol cost)
  storeU64 d offSold (← checkedAdd64 sold out)

@[noinline] def sell (a0 : AccountView) (progId ixPtr : Ptr) (ixLen : UInt64) : SolanaM Unit := do
  SolanaM.require (ixLen >= 17) Err.invalidInstructionData
  let seller := a0
  AccountView.requireNonDup seller
  let curve ← nextDistinct seller
  let mint ← nextDistinct curve
  let vault ← nextDistinct mint
  let sellerAta ← nextDistinct vault
  let tokProg ← nextDistinct sellerAta
  SolanaM.require (← AccountView.isSigner seller) Err.missingRequiredSignature
  SolanaM.require (← AccountView.isWritable seller) Err.invalidAccountData
  checkCurve curve progId
  requireRecorded curve mint offMint
  requireRecorded curve vault offVault
  checkToken2022 tokProg
  let t ← loadU64 ixPtr 1
  let minOut ← loadU64 ixPtr 9
  let d := AccountView.dataPtr curve
  SolanaM.require ((← loadU8 d offGrad) == 0) Err.invalidAccountData -- graduated: it trades on Lean AMM
  let realSol ← loadU64 d offReal
  let sold ← loadU64 d offSold
  let out ← sellStep realSol sold t minOut
  -- the tokens come back first, moved by their holder
  tokenTransferChecked tokProg sellerAta mint vault seller t kDecimals
  let curveLam ← AccountView.lamports curve
  let newCurveLam ← checkedSub64 curveLam out Err.insufficientFunds
  let sellerLam ← AccountView.lamports seller
  let newSellerLam ← checkedAdd64 sellerLam out
  AccountView.setLamports curve newCurveLam
  AccountView.setLamports seller newSellerLam
  storeU64 d offReal (realSol - out)
  storeU64 d offSold (sold - t)

/-! ## Graduation's calls to other programs

Built from lean-svm's CPI pieces (`writeMeta`, `writeAccountInfo`, `writeInstruction`,
`sysInvokeSignedC`), each in its own function and stack frame. Accounts lists longer than lean-svm's
five-argument calls are passed as arrays of `AccountView`s on the caller's stack. -/

/-- The curve's authority as a CPI signer, `["curv", curve, bump]`, written in the 72 bytes at `buf`;
returns the one-signer `SolSignerSeedsC` array. -/
@[inline] def curvSigner (buf curveKey : Ptr) (bump : UInt8) : SolanaM Ptr := do
  let seedsArr := buf + 8
  let signersArr := buf + 56
  storeU32 buf 0 tagCurv
  storeU8 buf 4 bump
  storeU64 seedsArr 0 buf
  storeU64 seedsArr 8 4
  storeU64 seedsArr 16 curveKey
  storeU64 seedsArr 24 32
  storeU64 seedsArr 32 (buf + 4)
  storeU64 seedsArr 40 1
  storeU64 signersArr 0 seedsArr
  storeU64 signersArr 8 3
  return signersArr

/-- Account `i` of a CPI: its meta and its info. -/
@[inline] def putAccount (metas infos i : UInt64) (acc : AccountView) (writable signer : UInt8) : SolanaM Unit := do
  writeMeta (metas + 16 * i) acc writable signer
  writeAccountInfo (infos + 56 * i) acc

/-- SPL Token `SyncNative` (17): a wrapped-SOL account's amount becomes its lamports less its rent. -/
@[noinline] def tokenSyncNative (tokProg acc : AccountView) : SolanaM Unit := do
  let buf ← stackAlloc 120
  let metas := buf + 40
  let infos := buf + 56
  let data := buf + 112
  storeU8 data 0 17
  putAccount metas infos 0 acc 1 0
  writeInstruction buf (AccountView.keyPtr tokProg) metas 1 data 1
  let rc ← sysInvokeSignedC buf infos 1 0 0
  SolanaM.require (rc == 0) rc

/-- System `Transfer` of `lamports` from the curve's authority to `to`, signed by the authority, with
the curve riding along (the System program ignores it). The lamports were just moved from the curve to
the authority directly, and the runtime checks at every call that the caller's lamports balance,
counting only the accounts the call names: both sides of that move must be named. `accs` holds the
system program, the authority, `to`, the curve. -/
@[noinline] def systemTransferFromAuth (accs : Ptr) (lamports : UInt64) (curveKey : Ptr) (bump : UInt8) : SolanaM Unit := do
  let sysProg ← loadU64 accs 0
  let buf ← stackAlloc 344
  let metas := buf + 40
  let infos := buf + 88
  let data := buf + 256
  storeU32 data 0 2
  storeU64 data 4 lamports
  putAccount metas infos 0 (← loadU64 accs 8) 1 1
  putAccount metas infos 1 (← loadU64 accs 16) 1 0
  putAccount metas infos 2 (← loadU64 accs 24) 1 0
  writeInstruction buf (AccountView.keyPtr sysProg) metas 3 data 12
  let signers ← curvSigner (buf + 272) curveKey bump
  let rc ← sysInvokeSignedC buf infos 3 signers 1
  SolanaM.require (rc == 0) rc

/-- SPL Token `Burn` (8) of `amount` from `account`, signed by the curve's authority. -/
@[noinline] def tokenBurnSigned (accs : Ptr) (amount : UInt64) (curveKey : Ptr) (bump : UInt8) : SolanaM Unit := do
  let tokProg ← loadU64 accs 0
  let account ← loadU64 accs 8
  let mint ← loadU64 accs 16
  let auth ← loadU64 accs 24
  let buf ← stackAlloc 344
  let metas := buf + 40
  let infos := buf + 88
  let data := buf + 256
  storeU8 data 0 8
  storeU64 data 1 amount
  putAccount metas infos 0 account 1 0
  putAccount metas infos 1 mint 1 0
  putAccount metas infos 2 auth 0 1
  writeInstruction buf (AccountView.keyPtr tokProg) metas 3 data 9
  let signers ← curvSigner (buf + 272) curveKey bump
  let rc ← sysInvokeSignedC buf infos 3 signers 1
  SolanaM.require (rc == 0) rc

/-- Lean AMM `OpenPool` `[0, bump, fee]`, with `accs` holding: pool, its authority, mint A, mint B,
vault A, vault B, LP mint, system program, SPL Token, A's token program, B's token program, Lean AMM.
The pool signs as a signer of the transaction. -/
@[noinline] def ammOpenPool (accs : Ptr) (bump : UInt8) : SolanaM Unit := do
  let buf ← stackAlloc 840
  let metas := buf + 40
  let infos := buf + 216
  let data := buf + 832
  storeU8 data 0 0
  storeU8 data 1 bump
  storeU16 data 2 kPoolFee
  putAccount metas infos 0 (← loadU64 accs 0) 1 1
  putAccount metas infos 1 (← loadU64 accs 8) 1 0
  putAccount metas infos 2 (← loadU64 accs 16) 0 0
  putAccount metas infos 3 (← loadU64 accs 24) 0 0
  putAccount metas infos 4 (← loadU64 accs 32) 0 0
  putAccount metas infos 5 (← loadU64 accs 40) 0 0
  putAccount metas infos 6 (← loadU64 accs 48) 0 0
  putAccount metas infos 7 (← loadU64 accs 56) 0 0
  putAccount metas infos 8 (← loadU64 accs 64) 0 0
  putAccount metas infos 9 (← loadU64 accs 72) 0 0
  putAccount metas infos 10 (← loadU64 accs 80) 0 0
  writeInstruction buf (AccountView.keyPtr (← loadU64 accs 88)) metas 11 data 4
  let rc ← sysInvokeSignedC buf infos 11 0 0
  SolanaM.require (rc == 0) rc

/-- Lean AMM `Deposit` `[1, maxA, maxB, minShares = 1]`, the depositor being the curve's authority,
with `accs` holding: the authority, pool, pool's authority, mint A, mint B, vault A, vault B, the
authority's A, its B, LP mint, its LP account, SPL Token, A's token program, B's, Lean AMM. -/
@[noinline] def ammDeposit (accs : Ptr) (maxA maxB : UInt64) (curveKey : Ptr) (bump : UInt8) : SolanaM Unit := do
  let buf ← stackAlloc 1152
  let metas := buf + 40
  let infos := buf + 264
  let data := buf + 1048 -- 25 bytes, to 1073
  storeU8 data 0 1
  storeU64 data 1 maxA
  storeU64 data 9 maxB
  storeU64 data 17 1
  putAccount metas infos 0 (← loadU64 accs 0) 0 1
  putAccount metas infos 1 (← loadU64 accs 8) 1 0
  putAccount metas infos 2 (← loadU64 accs 16) 0 0
  putAccount metas infos 3 (← loadU64 accs 24) 0 0
  putAccount metas infos 4 (← loadU64 accs 32) 0 0
  putAccount metas infos 5 (← loadU64 accs 40) 1 0
  putAccount metas infos 6 (← loadU64 accs 48) 1 0
  putAccount metas infos 7 (← loadU64 accs 56) 1 0
  putAccount metas infos 8 (← loadU64 accs 64) 1 0
  putAccount metas infos 9 (← loadU64 accs 72) 1 0
  putAccount metas infos 10 (← loadU64 accs 80) 1 0
  putAccount metas infos 11 (← loadU64 accs 88) 0 0
  putAccount metas infos 12 (← loadU64 accs 96) 0 0
  putAccount metas infos 13 (← loadU64 accs 104) 0 0
  writeInstruction buf (AccountView.keyPtr (← loadU64 accs 112)) metas 14 data 25
  let signers ← curvSigner (buf + 1080) curveKey bump
  let rc ← sysInvokeSignedC buf infos 14 signers 1
  SolanaM.require (rc == 0) rc

/-- Graduation (see the header): the curve's SOL and tokens into a new Lean AMM pool, its LP burnt. -/
@[noinline] def graduate (a0 : AccountView) (progId ixPtr : Ptr) (ixLen : UInt64) : SolanaM Unit := do
  SolanaM.require (ixLen >= 2) Err.invalidInstructionData
  let pool := a0
  AccountView.requireNonDup pool
  let poolAuth ← nextDistinct pool
  let curve ← nextDistinct poolAuth
  let auth ← nextDistinct curve
  let mint ← nextDistinct auth
  let native ← nextDistinct mint
  let poolVaultA ← nextDistinct native
  let poolVaultB ← nextDistinct poolVaultA
  let lpMint ← nextDistinct poolVaultB
  let vault ← nextDistinct lpMint
  let wsol ← nextDistinct vault
  let lp ← nextDistinct wsol
  let sysProg ← nextDistinct lp
  let tokProg ← nextDistinct sysProg
  let tok2022 ← nextDistinct tokProg
  let amm ← nextDistinct tok2022
  checkCurve curve progId
  requireRecorded curve mint offMint
  requireRecorded curve vault offVault
  checkSystemProg sysProg
  checkTokenProg tokProg
  checkToken2022 tok2022
  SolanaM.require (← keyIs amm AMM_W0 AMM_W1 AMM_W2 AMM_W3) Err.incorrectProgramId
  SolanaM.require (← keyIs native NATIVE_W0 NATIVE_W1 NATIVE_W2 NATIVE_W3) Err.invalidAccountData
  -- where the SOL and the LP tokens go: accounts of the curve's authority, which only this program signs for
  checkOwnedTokenAccount wsol tokProg native auth
  checkOwnedTokenAccount lp tokProg lpMint auth
  let d := AccountView.dataPtr curve
  SolanaM.require ((← loadU8 d offGrad) == 0) Err.invalidAccountData
  let realSol ← loadU64 d offReal
  let sold ← loadU64 d offSold
  let tokens ← loadU64 (AccountView.dataPtr vault) 64
  let sol ← gradStep realSol sold tokens
  -- the curve's SOL, wrapped: to the authority (the curve is this program's, so it can debit it
  -- directly), from the authority to its wrapped-SOL account (a System transfer the authority signs)
  let bump ← loadU8 d offBump
  let curveLam ← AccountView.lamports curve
  AccountView.setLamports curve (← checkedSub64 curveLam sol Err.insufficientFunds)
  let authLam ← AccountView.lamports auth
  AccountView.setLamports auth (← checkedAdd64 authLam sol)
  let t ← stackAlloc 32
  storeU64 t 0 sysProg
  storeU64 t 8 auth
  storeU64 t 16 wsol
  storeU64 t 24 curve
  systemTransferFromAuth t sol (AccountView.keyPtr curve) bump
  tokenSyncNative tokProg wsol
  let wrapped ← loadU64 (AccountView.dataPtr wsol) 64
  -- the pool: the token and SOL, no fee
  let o ← stackAlloc 96
  storeU64 o 0 pool
  storeU64 o 8 poolAuth
  storeU64 o 16 mint
  storeU64 o 24 native
  storeU64 o 32 poolVaultA
  storeU64 o 40 poolVaultB
  storeU64 o 48 lpMint
  storeU64 o 56 sysProg
  storeU64 o 64 tokProg
  storeU64 o 72 tok2022
  storeU64 o 80 tokProg
  storeU64 o 88 amm
  ammOpenPool o (← loadU8 ixPtr 1)
  -- everything in: the whole vault and all the wrapped SOL
  let p ← stackAlloc 120
  storeU64 p 0 auth
  storeU64 p 8 pool
  storeU64 p 16 poolAuth
  storeU64 p 24 mint
  storeU64 p 32 native
  storeU64 p 40 poolVaultA
  storeU64 p 48 poolVaultB
  storeU64 p 56 vault
  storeU64 p 64 wsol
  storeU64 p 72 lpMint
  storeU64 p 80 lp
  storeU64 p 88 tokProg
  storeU64 p 96 tok2022
  storeU64 p 104 tokProg
  storeU64 p 112 amm
  ammDeposit p tokens wrapped (AccountView.keyPtr curve) bump
  -- every LP token burnt: nobody can take the liquidity out
  let b ← stackAlloc 32
  storeU64 b 0 tokProg
  storeU64 b 8 lp
  storeU64 b 16 lpMint
  storeU64 b 24 auth
  tokenBurnSigned b (← loadU64 (AccountView.dataPtr lp) 64) (AccountView.keyPtr curve) bump
  storeU8 d offGrad 1
  storeU64 d offReal 0

def entrypoint (input : Ptr) : SolanaM Unit := do
  let (n, a0, ix, progId) ← Input.parseIxOnly input
  SolanaM.require (ix.len >= 1) Err.invalidInstructionData
  let op ← loadU8 ix.ptr 0
  if op == 0 then
    SolanaM.require (n == 6) Err.notEnoughAccountKeys
    init a0 progId ix.ptr ix.len
  else if op == 1 then
    SolanaM.require (n == 8) Err.notEnoughAccountKeys
    buy a0 progId ix.ptr ix.len
  else if op == 2 then
    SolanaM.require (n == 6) Err.notEnoughAccountKeys
    sell a0 progId ix.ptr ix.len
  else if op == 3 then
    SolanaM.require (n == 16) Err.notEnoughAccountKeys
    graduate a0 progId ix.ptr ix.len
  else
    SolanaM.fail Err.invalidInstructionData

end Launchpad
