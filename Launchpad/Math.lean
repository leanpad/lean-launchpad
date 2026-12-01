/-!
# The curve's formulas, on unbounded numbers

A launch's curve state is two numbers: `R`, the real SOL (lamports) paid in and not yet paid back,
and `S`, the tokens sold out of the vault and not yet sold back. The curve trades as a constant
product on *virtual* reserves:

    vSol = V0 + R        vTok = T0 - S

with pump.fun's numbers: `V0` = 30 SOL, `T0` = 1,073,000,000 tokens (6 decimals). At most `CAP` =
793,100,000 tokens are ever sold; the vault holds `TOTAL` = 1,000,000,000 tokens at launch, so the
other 206,900,000 stay in it.

The invariant `Inv R S` says the product of the virtual reserves never fell below where it started.
Every buy and sell keeps it (`buy_keeps_inv`, `sell_keeps_inv`), and from it, any sell of tokens
that were bought is paid out of the real SOL the curve holds (`sell_payable`): the SOL in the curve
always covers selling back every token in circulation.
-/

namespace Launchpad.Math

/-- Virtual SOL at launch: 30 SOL in lamports. -/
def V0 : Nat := 30000000000
/-- Virtual tokens at launch: 1,073,000,000 tokens with 6 decimals. -/
def T0 : Nat := 1073000000000000
/-- Tokens the curve sells at most: 793,100,000 with 6 decimals. -/
def CAP : Nat := 793100000000000
/-- The fixed supply, all of it in the vault at launch: 1,000,000,000 with 6 decimals. -/
def TOTAL : Nat := 1000000000000000

theorem cap_lt_t0 : CAP < T0 := by decide
theorem cap_le_total : CAP ≤ TOTAL := by decide
theorem v0_pos : 0 < V0 := by decide

/-- `⌈x / d⌉`. -/
def ceilDiv (x d : Nat) : Nat := (x + d - 1) / d

/-- A buy paying at most `L` lamports, at state `R`, `S`: `(cost, tokens out)`. It pays all of `L`
for `L·vTok / (vSol + L)` tokens, unless that is more than are left to sell (`CAP - S`); then it
takes exactly what is left, for the lamports that buys them, rounded up. -/
def buy (R S L : Nat) : Nat × Nat :=
  let vSol := V0 + R
  let vTok := T0 - S
  let rem := CAP - S
  let out := L * vTok / (vSol + L)
  if out ≤ rem then (L, out) else (ceilDiv (rem * vSol) (vTok - rem), rem)

/-- A sell of `t` tokens at state `R`, `S`: the lamports it pays, `t·vSol / (vTok + t)`, rounded down. -/
def sellOut (R S t : Nat) : Nat := t * (V0 + R) / (T0 - S + t)

/-- The curve's invariant: no more than `CAP` sold, and the virtual product no lower than at launch. -/
def Inv (R S : Nat) : Prop := S ≤ CAP ∧ V0 * T0 ≤ (V0 + R) * (T0 - S)

/-! ## The product of the virtual reserves -/

/-- Paying `L` for the floor of what it buys keeps the product. -/
theorem prod_buy_floor (a b L : Nat) : a * b ≤ (a + L) * (b - L * b / (a + L)) := by
  by_cases hz : a + L = 0
  · have : a = 0 := by omega
    simp [this]
  · have hmul : L * b / (a + L) * (a + L) ≤ L * b := Nat.div_mul_le_self (L * b) (a + L)
    have hsub : (a + L) * (L * b / (a + L)) ≤ L * b := by rw [Nat.mul_comm]; exact hmul
    rw [Nat.mul_sub_left_distrib]
    have hexp : (a + L) * b = a * b + L * b := Nat.add_mul a L b
    omega

/-- `x ≤ ⌈x / d⌉ · d`. -/
theorem le_ceilDiv_mul (x d : Nat) (hd : 0 < d) : x ≤ ceilDiv x d * d := by
  unfold ceilDiv
  have h1 := Nat.div_add_mod (x + d - 1) d
  have h2 := Nat.mod_lt (x + d - 1) hd
  have h3 : d * ((x + d - 1) / d) = (x + d - 1) / d * d := Nat.mul_comm _ _
  omega

/-- `⌈x / d⌉ ≤ L` when `x ≤ d · L`. -/
theorem ceilDiv_le (x d L : Nat) (hd : 0 < d) (h : x ≤ d * L) : ceilDiv x d ≤ L := by
  unfold ceilDiv
  have : (x + d - 1) / d < L + 1 := by
    apply (Nat.div_lt_iff_lt_mul hd).mpr
    have e : (L + 1) * d = d * L + d := by rw [Nat.add_mul, Nat.one_mul, Nat.mul_comm]
    omega
  omega

/-- Taking the last `r` tokens for `⌈r·a / (b - r)⌉` keeps the product. -/
theorem prod_buy_ceil (a b r : Nat) (hr : r < b) :
    a * b ≤ (a + ceilDiv (r * a) (b - r)) * (b - r) := by
  have hd : 0 < b - r := by omega
  have hc := le_ceilDiv_mul (r * a) (b - r) hd
  have hexp : (a + ceilDiv (r * a) (b - r)) * (b - r) = a * (b - r) + ceilDiv (r * a) (b - r) * (b - r) :=
    Nat.add_mul _ _ _
  have hb : a * b = a * (b - r) + a * r := by
    rw [← Nat.mul_add]; congr 1; omega
  have hra : r * a = a * r := Nat.mul_comm _ _
  omega

/-- Selling `t` for the floor of what it pays keeps the product. -/
theorem prod_sell (a b t : Nat) :
    a * b ≤ (a - t * a / (b + t)) * (b + t) := by
  have hmul : t * a / (b + t) * (b + t) ≤ t * a := Nat.div_mul_le_self (t * a) (b + t)
  rw [Nat.sub_mul]
  have hexp : a * (b + t) = a * b + a * t := Nat.mul_add a b t
  have hc : t * a = a * t := Nat.mul_comm _ _
  omega

/-! ## The invariant -/

theorem inv_init : Inv 0 0 := by
  refine ⟨Nat.zero_le _, ?_⟩
  simp

/-- A buy never sells past `CAP`, never costs more than offered, and keeps the invariant. -/
theorem buy_keeps_inv (R S L : Nat) (h : Inv R S) :
    (buy R S L).1 ≤ L ∧ (buy R S L).2 ≤ CAP - S ∧ Inv (R + (buy R S L).1) (S + (buy R S L).2) := by
  obtain ⟨hS, hk⟩ := h
  have hct := cap_lt_t0
  unfold buy
  simp only
  split
  · rename_i hout
    refine ⟨Nat.le_refl _, hout, by omega, ?_⟩
    have hp := prod_buy_floor (V0 + R) (T0 - S) L
    have e1 : V0 + (R + L) = V0 + R + L := (Nat.add_assoc _ _ _).symm
    have e2 : T0 - (S + L * (T0 - S) / (V0 + R + L)) = T0 - S - L * (T0 - S) / (V0 + R + L) := by omega
    rw [e1, e2]
    exact Nat.le_trans hk hp
  · rename_i hout
    have hlt : CAP - S < T0 - S := by omega
    have hp := prod_buy_ceil (V0 + R) (T0 - S) (CAP - S) hlt
    -- the clamped cost is no more than offered
    have hcost : ceilDiv ((CAP - S) * (V0 + R)) (T0 - S - (CAP - S)) ≤ L := by
      -- L·vTok / (vSol + L) > rem, so L·(vTok - rem) > rem·vSol, so ⌈rem·vSol / (vTok - rem)⌉ ≤ L
      have hd : 0 < T0 - S - (CAP - S) := by omega
      have hgt : CAP - S < L * (T0 - S) / (V0 + R + L) := by omega
      have hpos : 0 < V0 + R + L := by have := v0_pos; omega
      have h1 : (CAP - S + 1) * (V0 + R + L) ≤ L * (T0 - S) := by
        have := (Nat.le_div_iff_mul_le hpos).mp hgt
        exact this
      apply ceilDiv_le _ _ _ hd
      -- from (rem+1)(vSol+L) ≤ L·vTok = L·d + L·rem: rem·vSol ≤ d·L
      have e3 : L * (T0 - S) = L * (T0 - S - (CAP - S)) + L * (CAP - S) := by
        rw [← Nat.mul_add]; congr 1; omega
      have e4 : (CAP - S + 1) * (V0 + R + L) = (CAP - S) * (V0 + R) + (CAP - S) * L + (V0 + R + L) := by
        rw [Nat.add_mul, Nat.one_mul, Nat.mul_add]
      have e5 : (T0 - S - (CAP - S)) * L = L * (T0 - S - (CAP - S)) := Nat.mul_comm _ _
      have e6 : (CAP - S) * L = L * (CAP - S) := Nat.mul_comm _ _
      generalize (CAP - S) * (V0 + R) = x at *
      generalize L * (T0 - S - (CAP - S)) = y at *
      generalize L * (CAP - S) = z at *
      omega
    refine ⟨hcost, Nat.le_refl _, by omega, ?_⟩
    have e1 : V0 + (R + ceilDiv ((CAP - S) * (V0 + R)) (T0 - S - (CAP - S))) =
        V0 + R + ceilDiv ((CAP - S) * (V0 + R)) (T0 - S - (CAP - S)) := (Nat.add_assoc _ _ _).symm
    have e2 : T0 - (S + (CAP - S)) = T0 - S - (CAP - S) := by omega
    rw [e1, e2]
    exact Nat.le_trans hk hp

/-- **Sells are always payable**: under the invariant, selling back any `t` of the `S` tokens sold
pays no more than the real SOL `R` the curve holds. -/
theorem sell_payable (R S t : Nat) (h : Inv R S) (ht : t ≤ S) : sellOut R S t ≤ R := by
  obtain ⟨hS, hk⟩ := h
  have hct := cap_lt_t0
  unfold sellOut
  have hpos : 0 < T0 - S + t := by omega
  apply Nat.div_le_of_le_mul
  -- R·(T0 - S) ≥ V0·S ≥ V0·t, so t·(V0 + R) ≤ R·(T0 - S + t)
  have e1 : (V0 + R) * (T0 - S) = V0 * (T0 - S) + R * (T0 - S) := Nat.add_mul _ _ _
  have e2 : V0 * T0 = V0 * (T0 - S) + V0 * S := by rw [← Nat.mul_add]; congr 1; omega
  have e3 : V0 * t ≤ V0 * S := Nat.mul_le_mul_left V0 ht
  have e4 : t * (V0 + R) = V0 * t + R * t := by rw [Nat.mul_add, Nat.mul_comm t V0, Nat.mul_comm t R]
  have e5 : (T0 - S + t) * R = R * (T0 - S) + R * t := by rw [Nat.mul_comm, Nat.mul_add]
  omega

/-- A sell of at most what was sold keeps the invariant. -/
theorem sell_keeps_inv (R S t : Nat) (h : Inv R S) (ht : t ≤ S) : Inv (R - sellOut R S t) (S - t) := by
  have hpay := sell_payable R S t h ht
  obtain ⟨hS, hk⟩ := h
  have hct := cap_lt_t0
  refine ⟨by omega, ?_⟩
  have hp := prod_sell (V0 + R) (T0 - S) t
  have e1 : V0 + (R - sellOut R S t) = V0 + R - t * (V0 + R) / (T0 - S + t) := by
    unfold sellOut at hpay ⊢; omega
  have e2 : T0 - (S - t) = T0 - S + t := by omega
  rw [e1, e2]
  exact Nat.le_trans hk hp

/-- At sell-out the curve holds at least what the whole curve costs, about 85.005 SOL: a graduation,
which moves all of it into the pool, always opens the pool with at least that. -/
theorem sold_out_sol (R : Nat) (h : Inv R CAP) : 85005359057 ≤ R := by
  unfold Inv V0 T0 CAP at h
  obtain ⟨_, h2⟩ := h
  rw [show (1073000000000000 : Nat) - 793100000000000 = 279900000000000 from rfl] at h2
  omega

end Launchpad.Math
