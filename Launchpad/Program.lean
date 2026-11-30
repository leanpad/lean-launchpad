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

## Accounts and instructions

Curve account (104 bytes, owned by the program; created by the launcher as a new keypair):

    [0..8]    magic "LNCHCRV1"
    [8]       bump of the authority ["curv", curve, bump]
    [16..48]  mint                  [48..80]  vault
    [80..88]  realSol: lamports paid in and not paid back
    [88..96]  sold: tokens out of the vault and not sold back
    [96..104] createdAt: unix timestamp of `init`

    0 Init  [0, bump]
            curve (W,S), authority (W), mint, vault, system program, Token-2022
    1 Buy   [1, maxLamports u64, minTokens u64]
            buyer (W,S), curve (W), authority, mint, vault (W), buyer's token account (W),
            system program, Token-2022
    2 Sell  [2, tokens u64, minLamports u64]
            seller (W,S), curve (W), mint, vault (W), seller's token account (W), Token-2022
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
  else
    SolanaM.fail Err.invalidInstructionData

end Launchpad
