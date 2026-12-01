import Launchpad.Math
import Launchpad.Program

/-!
# The program's arithmetic, verified

`Launchpad.Program` works out every amount it moves and every count it writes with `buyStep` and
`sellStep`. These theorems are about those functions themselves, as lean-svm runs them (its `SolanaM`
over its machine state), using lean-svm's proven specifications of its 128-bit multiply-and-divide.
Whenever one succeeds, its results are the formulas of `Launchpad.Math` on the inputs read as
unbounded numbers, so the curve's invariant holds of what the instruction then writes, and a sell
pays out no more than the curve's real SOL.

The stepping lemmas are those of Lean AMM's `LeanAmm/Verify.lean` (MidTermDev, Apache-2.0).
-/

namespace Launchpad.Verify

open LeanSVM LeanSVM.Math

/-! ## Stepping through `SolanaM` -/

theorem bind_ok {α β : Type} {m : SolanaM α} {f : α → SolanaM β} {s s' : SvmState} {b : β}
    (h : (m >>= f) s = .ok b s') : ∃ a s1, m s = .ok a s1 ∧ f a s1 = .ok b s' := by
  simp only [Bind.bind, SolanaM.bind] at h
  cases hm : m s with
  | ok a s1 => rw [hm] at h; exact ⟨a, s1, rfl, h⟩
  | err c s1 => rw [hm] at h; cases h

theorem require_ok {c : Bool} {e : UInt64} {s s' : SvmState} {u : Unit}
    (h : SolanaM.require c e s = .ok u s') : c = true ∧ s' = s := by
  unfold SolanaM.require at h
  by_cases hc : c = true
  · simp only [hc, ite_true, SolanaM.pure] at h
    cases h; exact ⟨hc, rfl⟩
  · simp only [hc] at h
    cases h

theorem pure_ok {α : Type} {a b : α} {s s' : SvmState} (h : (pure a : SolanaM α) s = .ok b s') : a = b ∧ s' = s := by
  simp only [Pure.pure, SolanaM.pure] at h
  cases h; exact ⟨rfl, rfl⟩

theorem toNat_lt (x : UInt64) : x.toNat < 18446744073709551616 := x.toNat_lt

theorem checkedAdd64_ok {a b r : UInt64} {s s' : SvmState} (h : checkedAdd64 a b s = .ok r s') :
    r.toNat = a.toNat + b.toNat ∧ s' = s := by
  unfold checkedAdd64 at h
  obtain ⟨_, s1, h1, h2⟩ := bind_ok h
  obtain ⟨hc, rfl⟩ := require_ok h1
  obtain ⟨rfl, rfl⟩ := pure_ok h2
  refine ⟨?_, rfl⟩
  have hge : (a + b).toNat ≥ a.toNat := by
    simp only [ge_iff_le, decide_eq_true_eq] at hc
    exact UInt64.le_iff_toNat_le.mp hc
  have hsum : (a + b).toNat = (a.toNat + b.toNat) % 18446744073709551616 := UInt64.toNat_add a b
  have := toNat_lt a
  have := toNat_lt b
  omega

theorem mulDiv64_ok {a b d q : UInt64} {s s' : SvmState} (n : Nat) (hsp : n ≤ s.stackSp.toNat) (h8 : 8 ≤ n)
    (h : mulDiv64 a b d s = .ok q s') :
    0 < d.toNat ∧ q.toNat = a.toNat * b.toNat / d.toNat ∧ n - 8 ≤ s'.stackSp.toNat := by
  obtain ⟨hd, hq, hst, _⟩ := mulDiv64_ok_spec a b d q s s' (by omega) h
  refine ⟨hd, hq, ?_⟩
  rcases hst with h1 | h1
  · rw [h1]; omega
  · rw [h1, UInt64.toNat_sub_of_le]
    · simp; omega
    · exact UInt64.le_iff_toNat_le.mpr (by simp; omega)

theorem mulDiv64Ceil_ok {a b d q : UInt64} {s s' : SvmState} (n : Nat) (hsp : n ≤ s.stackSp.toNat) (h8 : 8 ≤ n)
    (h : mulDiv64Ceil a b d s = .ok q s') :
    0 < d.toNat ∧ q.toNat = (a.toNat * b.toNat + d.toNat - 1) / d.toNat ∧ n - 8 ≤ s'.stackSp.toNat := by
  obtain ⟨hd, hq, hst, _⟩ := mulDiv64Ceil_ok_spec a b d q s s' (by omega) h
  refine ⟨hd, hq, ?_⟩
  rcases hst with h1 | h1
  · rw [h1]; omega
  · rw [h1, UInt64.toNat_sub_of_le]
    · simp; omega
    · exact UInt64.le_iff_toNat_le.mpr (by simp; omega)

theorem le_toNat {a b : UInt64} (h : a ≤ b) : a.toNat ≤ b.toNat := UInt64.le_iff_toNat_le.mp h
theorem lt_toNat {a b : UInt64} (h : a < b) : a.toNat < b.toNat := UInt64.lt_iff_toNat_lt.mp h

/-! ## The constants are the formulas' -/

theorem kV0_eq : kV0.toNat = Launchpad.Math.V0 := rfl
theorem kT0_eq : kT0.toNat = Launchpad.Math.T0 := rfl
theorem kCap_eq : kCap.toNat = Launchpad.Math.CAP := rfl

theorem sub_toNat {a b : UInt64} (h : b.toNat ≤ a.toNat) : (a - b).toNat = a.toNat - b.toNat :=
  UInt64.toNat_sub_of_le _ _ (UInt64.le_iff_toNat_le.mpr h)

/-! ## Buys -/

theorem buyStep_ok (R S maxIn minOut : UInt64) (s s' : SvmState) (cost out : UInt64)
    (hsp : 32 ≤ s.stackSp.toNat)
    (h : buyStep R S maxIn minOut s = .ok (cost, out) s') :
    cost.toNat = (Launchpad.Math.buy R.toNat S.toNat maxIn.toNat).1 ∧
    out.toNat = (Launchpad.Math.buy R.toNat S.toNat maxIn.toNat).2 ∧
    0 < out.toNat ∧ minOut.toNat ≤ out.toNat := by
  have hct := Launchpad.Math.cap_lt_t0
  unfold buyStep at h
  obtain ⟨_, s1, h1, k1⟩ := bind_ok h
  obtain ⟨hpre, rfl⟩ := require_ok h1
  simp only [Bool.and_eq_true, decide_eq_true_eq] at hpre
  obtain ⟨_, hS⟩ := hpre
  have hSN : S.toNat < Launchpad.Math.CAP := by rw [← kCap_eq]; exact lt_toNat hS
  have hvTok : (kT0 - S).toNat = Launchpad.Math.T0 - S.toNat := by
    rw [sub_toNat (by rw [kT0_eq]; omega), kT0_eq]
  have hrem : (kCap - S).toNat = Launchpad.Math.CAP - S.toNat := by
    rw [sub_toNat (by rw [kCap_eq]; omega), kCap_eq]
  obtain ⟨vSol, s2, h2, k2⟩ := bind_ok k1
  obtain ⟨hvSol, rfl⟩ := checkedAdd64_ok h2
  obtain ⟨total, s3, h3, k3⟩ := bind_ok k2
  obtain ⟨htotal, rfl⟩ := checkedAdd64_ok h3
  obtain ⟨o, s4, h4, k4⟩ := bind_ok k3
  obtain ⟨_, hq, hsp4⟩ := mulDiv64_ok 32 hsp (by omega) h4
  rw [kV0_eq] at hvSol
  rw [hvTok, htotal, hvSol] at hq
  unfold Launchpad.Math.buy
  simp only
  split at k4
  · rename_i hle
    have hleN : o.toNat ≤ Launchpad.Math.CAP - S.toNat := by rw [← hrem]; exact le_toNat hle
    obtain ⟨_, s5, h5, k5⟩ := bind_ok k4
    obtain ⟨hchk, rfl⟩ := require_ok h5
    obtain ⟨hpure, rfl⟩ := pure_ok k5
    simp only [Prod.mk.injEq] at hpure
    obtain ⟨rfl, rfl⟩ := hpure
    simp only [Bool.and_eq_true, decide_eq_true_eq] at hchk
    obtain ⟨hpos, hmin⟩ := hchk
    rw [← hq]
    simp only [hleN, ite_true]
    exact ⟨trivial, trivial, lt_toNat hpos, le_toNat hmin⟩
  · rename_i hgt
    have hgtN : ¬ o.toNat ≤ Launchpad.Math.CAP - S.toNat := by
      rw [← hrem]; intro hc; exact hgt (UInt64.le_iff_toNat_le.mpr hc)
    obtain ⟨c, s5, h5, k5⟩ := bind_ok k4
    obtain ⟨_, hc, _⟩ := mulDiv64Ceil_ok 24 hsp4 (by omega) h5
    obtain ⟨_, s6, h6, k6⟩ := bind_ok k5
    obtain ⟨hchk, rfl⟩ := require_ok h6
    obtain ⟨hpure, rfl⟩ := pure_ok k6
    simp only [Prod.mk.injEq] at hpure
    obtain ⟨rfl, rfl⟩ := hpure
    simp only [Bool.and_eq_true, decide_eq_true_eq] at hchk
    obtain ⟨_, hmin⟩ := hchk
    rw [← hq]
    simp only [hgtN, ite_false]
    have hd : (kT0 - kCap).toNat = Launchpad.Math.T0 - S.toNat - (Launchpad.Math.CAP - S.toNat) := by
      rw [sub_toNat (by rw [kT0_eq, kCap_eq]; omega), kT0_eq, kCap_eq]; omega
    rw [hc, hrem, hvSol, hd]
    refine ⟨rfl, rfl, by omega, ?_⟩
    have := le_toNat hmin
    rw [hrem] at this
    exact this

/-- A buy that succeeds writes a state that keeps the invariant, never sells past `CAP`, and never
charges more than the buyer offered. -/
theorem buy_keeps_inv (R S maxIn minOut : UInt64) (s s' : SvmState) (cost out : UInt64)
    (hsp : 32 ≤ s.stackSp.toNat) (hinv : Launchpad.Math.Inv R.toNat S.toNat)
    (h : buyStep R S maxIn minOut s = .ok (cost, out) s') :
    cost.toNat ≤ maxIn.toNat ∧ Launchpad.Math.Inv (R.toNat + cost.toNat) (S.toNat + out.toNat) := by
  obtain ⟨hc, ho, _, _⟩ := buyStep_ok R S maxIn minOut s s' cost out hsp h
  obtain ⟨h1, _, h3⟩ := Launchpad.Math.buy_keeps_inv R.toNat S.toNat maxIn.toNat hinv
  rw [hc, ho]
  exact ⟨h1, h3⟩

/-! ## Sells -/

theorem sellStep_ok (R S t minOut : UInt64) (s s' : SvmState) (out : UInt64)
    (hsp : 32 ≤ s.stackSp.toNat)
    (h : sellStep R S t minOut s = .ok out s') :
    out.toNat = Launchpad.Math.sellOut R.toNat S.toNat t.toNat ∧
    0 < out.toNat ∧ minOut.toNat ≤ out.toNat ∧ out.toNat ≤ R.toNat ∧ t.toNat ≤ S.toNat := by
  have hct := Launchpad.Math.cap_lt_t0
  unfold sellStep at h
  obtain ⟨_, s1, h1, k1⟩ := bind_ok h
  obtain ⟨hpre, rfl⟩ := require_ok h1
  simp only [Bool.and_eq_true, decide_eq_true_eq] at hpre
  obtain ⟨⟨_, htS⟩, hS⟩ := hpre
  have hSN : S.toNat ≤ Launchpad.Math.CAP := by rw [← kCap_eq]; exact le_toNat hS
  have hvTok : (kT0 - S).toNat = Launchpad.Math.T0 - S.toNat := by
    rw [sub_toNat (by rw [kT0_eq]; omega), kT0_eq]
  obtain ⟨vSol, s2, h2, k2⟩ := bind_ok k1
  obtain ⟨hvSol, rfl⟩ := checkedAdd64_ok h2
  obtain ⟨den, s3, h3, k3⟩ := bind_ok k2
  obtain ⟨hden, rfl⟩ := checkedAdd64_ok h3
  obtain ⟨o, s4, h4, k4⟩ := bind_ok k3
  obtain ⟨_, hq, _⟩ := mulDiv64_ok 32 hsp (by omega) h4
  obtain ⟨_, s5, h5, k5⟩ := bind_ok k4
  obtain ⟨hchk, rfl⟩ := require_ok h5
  obtain ⟨rfl, rfl⟩ := pure_ok k5
  simp only [Bool.and_eq_true, decide_eq_true_eq] at hchk
  obtain ⟨⟨hpos, hmin⟩, hR⟩ := hchk
  rw [kV0_eq] at hvSol
  rw [hvTok] at hden
  refine ⟨?_, lt_toNat hpos, le_toNat hmin, le_toNat hR, le_toNat htS⟩
  unfold Launchpad.Math.sellOut
  rw [hq, hvSol, hden]

/-- A sell that succeeds writes a state that keeps the invariant. (`Math.sell_payable` shows the
program's `out ≤ R` check never refuses a sell when the invariant holds.) -/
theorem sell_keeps_inv (R S t minOut : UInt64) (s s' : SvmState) (out : UInt64)
    (hsp : 32 ≤ s.stackSp.toNat) (hinv : Launchpad.Math.Inv R.toNat S.toNat)
    (h : sellStep R S t minOut s = .ok out s') :
    Launchpad.Math.Inv (R.toNat - out.toNat) (S.toNat - t.toNat) := by
  obtain ⟨ho, _, _, _, ht⟩ := sellStep_ok R S t minOut s s' out hsp h
  rw [ho]
  exact Launchpad.Math.sell_keeps_inv R.toNat S.toNat t.toNat hinv ht

/-! ## Graduation -/

/-- A graduation that succeeds happens only at sell-out, every token the curve sells sold, and moves
all of the curve's real SOL (`Math.sold_out_sol`: at least 85.005 SOL) to the pool. -/
theorem gradStep_ok (R S t : UInt64) (s s' : SvmState) (sol : UInt64)
    (h : gradStep R S t s = .ok sol s') :
    S.toNat = Launchpad.Math.CAP ∧ sol = R ∧ 0 < R.toNat ∧ 0 < t.toNat := by
  unfold gradStep at h
  obtain ⟨_, s1, h1, k1⟩ := bind_ok h
  obtain ⟨hpre, rfl⟩ := require_ok h1
  obtain ⟨rfl, rfl⟩ := pure_ok k1
  simp only [Bool.and_eq_true, decide_eq_true_eq, beq_iff_eq] at hpre
  obtain ⟨⟨hS, hR⟩, ht⟩ := hpre
  refine ⟨by rw [hS, kCap_eq], rfl, ?_, ?_⟩
  · have := lt_toNat hR; simpa using this
  · have := lt_toNat ht; simpa using this

/-- After a graduation (`sold = CAP`), the curve sells no more tokens: a buy is refused, whatever it
offers. -/
theorem no_buy_after_grad (R maxIn minOut : UInt64) (s s' : SvmState) (r : UInt64 × UInt64) :
    buyStep R kCap maxIn minOut s ≠ .ok r s' := by
  intro h
  unfold buyStep at h
  obtain ⟨_, s1, h1, _⟩ := bind_ok h
  obtain ⟨hpre, _⟩ := require_ok h1
  simp at hpre

/-- After a graduation (`realSol = 0`), the curve buys nothing back: a sell is refused, whatever it
asks, since it could only be paid from SOL the curve no longer has. -/
theorem no_sell_after_grad (S t minOut : UInt64) (s s' : SvmState) (out : UInt64) :
    sellStep 0 S t minOut s ≠ .ok out s' := by
  intro h
  unfold sellStep at h
  obtain ⟨_, s1, h1, k1⟩ := bind_ok h
  obtain ⟨_, rfl⟩ := require_ok h1
  obtain ⟨_, s2, _, k2⟩ := bind_ok k1
  obtain ⟨_, s3, _, k3⟩ := bind_ok k2
  obtain ⟨o, s4, _, k4⟩ := bind_ok k3
  obtain ⟨_, s5, h5, _⟩ := bind_ok k4
  obtain ⟨hchk, _⟩ := require_ok h5
  simp only [Bool.and_eq_true, decide_eq_true_eq] at hchk
  obtain ⟨⟨hpos, _⟩, hR⟩ := hchk
  have h1 := lt_toNat hpos
  have h2 := le_toNat hR
  simp at h1 h2
  omega

end Launchpad.Verify
