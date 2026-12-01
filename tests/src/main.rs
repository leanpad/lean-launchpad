//! Lean Launchpad in LiteSVM: Agave's runtime, with the real Token-2022 and associated token account
//! programs. Each launch is made the way the web app makes it (one transaction: the mint with its
//! metadata, the whole supply into the vault, the mint authority dropped, the curve, `init`). Every
//! amount is compared with the formulas of `Launchpad.Math` worked out here, every attack the program
//! must refuse is tried, and a random run checks after every step that the vault and the curve's
//! lamports match what the curve counts, and at the end that everyone can sell everything back.
//! Graduation runs against Lean AMM's mainnet binary (`tests/fixtures/lean_amm.so`) at its address.
//!
//!     cargo run --release --manifest-path tests/Cargo.toml

use {
    litesvm::LiteSVM,
    solana_address::{address, Address},
    solana_clock::Clock,
    solana_instruction::{account_meta::AccountMeta, Instruction},
    solana_keypair::Keypair,
    solana_message::Message,
    solana_signer::Signer,
    solana_transaction::Transaction,
};

const TOKEN_2022: Address = address!("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
const TOKEN: Address = address!("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const ATA: Address = address!("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
const SYSTEM: Address = address!("11111111111111111111111111111111");

const V0: u64 = 30_000_000_000;
const T0: u64 = 1_073_000_000_000_000;
const CAP: u64 = 793_100_000_000_000;
const TOTAL: u64 = 1_000_000_000_000_000;
const DECIMALS: u8 = 6;
const CURVE_SIZE: usize = 104;
const SOL: u64 = 1_000_000_000;

const META_INIT: [u8; 8] = [210, 225, 30, 162, 88, 184, 77, 141]; // spl_token_metadata_interface:initialize_account
const META_AUTH: [u8; 8] = [215, 228, 166, 228, 84, 100, 86, 123]; // spl_token_metadata_interface:update_the_authority

// ---------------------------------------------------------------- the formulas of Launchpad.Math

fn mul_div(a: u64, b: u64, d: u64) -> u64 {
    (a as u128 * b as u128 / d as u128) as u64
}
fn buy_math(r: u64, s: u64, l: u64) -> (u64, u64) {
    let v_sol = V0 + r;
    let v_tok = T0 - s;
    let rem = CAP - s;
    let out = mul_div(l, v_tok, v_sol + l);
    if out <= rem {
        (l, out)
    } else {
        let d = (v_tok - rem) as u128;
        (((rem as u128 * v_sol as u128 + d - 1) / d) as u64, rem)
    }
}
fn sell_math(r: u64, s: u64, t: u64) -> u64 {
    mul_div(t, V0 + r, T0 - s + t)
}

// ---------------------------------------------------------------- the chain

struct Chain {
    svm: LiteSVM,
    payer: Keypair,
    program: Address,
}

fn create_account(from: &Address, to: &Address, lamports: u64, space: u64, owner: &Address) -> Instruction {
    let mut data = vec![0u8, 0, 0, 0];
    data.extend_from_slice(&lamports.to_le_bytes());
    data.extend_from_slice(&space.to_le_bytes());
    data.extend_from_slice(owner.as_ref());
    Instruction {
        program_id: SYSTEM,
        accounts: vec![AccountMeta::new(*from, true), AccountMeta::new(*to, true)],
        data,
    }
}
fn ata_address(owner: &Address, mint: &Address) -> Address {
    Address::find_program_address(&[owner.as_ref(), TOKEN_2022.as_ref(), mint.as_ref()], &ATA).0
}
fn create_ata(payer: &Address, owner: &Address, mint: &Address) -> Instruction {
    Instruction {
        program_id: ATA,
        accounts: vec![
            AccountMeta::new(*payer, true),
            AccountMeta::new(ata_address(owner, mint), false),
            AccountMeta::new_readonly(*owner, false),
            AccountMeta::new_readonly(*mint, false),
            AccountMeta::new_readonly(SYSTEM, false),
            AccountMeta::new_readonly(TOKEN_2022, false),
        ],
        data: vec![1], // idempotent
    }
}
fn borsh_str(v: &mut Vec<u8>, s: &str) {
    v.extend_from_slice(&(s.len() as u32).to_le_bytes());
    v.extend_from_slice(s.as_bytes());
}

impl Chain {
    fn new() -> Chain {
        let so = std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/../build/launchpad.so"))
            .expect("build/launchpad.so is missing: run `make` first");
        let mut svm = LiteSVM::new();
        let payer = Keypair::new();
        let program = Address::new_unique();
        svm.add_program(program, &so).expect("the program does not load");
        // Lean AMM as it runs on mainnet (`solana program dump AMXwyCL9…9n8E`), at its address
        let amm = std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/fixtures/lean_amm.so")).expect("tests/fixtures/lean_amm.so is missing");
        svm.add_program(AMM, &amm).expect("Lean AMM does not load");
        if svm.get_account(&NATIVE_MINT).map_or(true, |a| a.data.is_empty()) {
            let mut d = vec![0u8; 82];
            d[44] = 9;
            d[45] = 1;
            let lamports = svm.minimum_balance_for_rent_exemption(82);
            svm.set_account(NATIVE_MINT, solana_account::Account { lamports, data: d, owner: TOKEN, executable: false, rent_epoch: 0 }).unwrap();
        }
        svm.airdrop(&payer.pubkey(), 10_000 * SOL).unwrap();
        Chain { svm, payer, program }
    }

    fn send(&mut self, ixs: &[Instruction], signers: &[&Keypair]) -> Result<u64, String> {
        self.send_as(&self.payer.insecure_clone(), ixs, signers)
    }

    fn send_as(&mut self, fee_payer: &Keypair, ixs: &[Instruction], signers: &[&Keypair]) -> Result<u64, String> {
        self.svm.expire_blockhash();
        let msg = Message::new(ixs, Some(&fee_payer.pubkey()));
        let mut all: Vec<&Keypair> = vec![fee_payer];
        for s in signers {
            if s.pubkey() != fee_payer.pubkey() {
                all.push(s);
            }
        }
        let tx = Transaction::new(&all, msg, self.svm.latest_blockhash());
        match self.svm.send_transaction(tx) {
            Ok(m) => Ok(m.compute_units_consumed),
            Err(e) => {
                if std::env::var("LOGS").is_ok() { eprintln!("{}", e.meta.logs.join("\n")); }
                Err(format!("{:?} {:?}", e.err, e.meta.logs.last()))
            }
        }
    }

    fn data(&self, a: &Address) -> Vec<u8> {
        self.svm.get_account(a).map(|x| x.data).unwrap_or_default()
    }
    fn lamports(&self, a: &Address) -> u64 {
        self.svm.get_account(a).map(|x| x.lamports).unwrap_or(0)
    }
    fn u64_at(&self, a: &Address, o: usize) -> u64 {
        u64::from_le_bytes(self.data(a)[o..o + 8].try_into().unwrap())
    }
    fn balance(&self, a: &Address) -> u64 {
        let d = self.data(a);
        if d.len() < 72 { 0 } else { u64::from_le_bytes(d[64..72].try_into().unwrap()) }
    }
    fn rent(&self, len: usize) -> u64 {
        self.svm.minimum_balance_for_rent_exemption(len)
    }
}

// ---------------------------------------------------------------- a launch

#[derive(Clone, Debug)]
struct Launch {
    curve: Address,
    auth: Address,
    bump: u8,
    mint: Address,
    vault: Address,
}

/// How a launch is made: the honest one is `Opts::default()`; each other field is one way a creator
/// might try to keep a power, which `init` must refuse.
#[derive(Default, Clone)]
struct Opts {
    keep_mint_authority: bool,
    freeze_authority: bool,
    keep_metadata_authority: bool,
    pointer_authority: bool,
    permanent_delegate: bool,
    supply: Option<u64>,      // tokens minted, if not TOTAL
    vault_owner: Option<Address>, // a vault that is not the curve authority's
    bump_off: Option<u8>,     // a bump this far below the canonical one
    decimals: Option<u8>,
    no_curve_signature: bool,
    token_program: Option<Address>,
}

impl Launch {
    fn curve_state(&self, c: &Chain) -> (u64, u64) {
        (c.u64_at(&self.curve, 80), c.u64_at(&self.curve, 88))
    }
}

fn launch_ixs(c: &Chain, creator: &Address, mint: &Keypair, curve: &Keypair, o: &Opts) -> (Vec<Instruction>, Launch) {
    let (auth, bump) = Address::find_program_address(&[b"curv", curve.pubkey().as_ref()], &c.program);
    let (name, symbol, uri) = ("Lean Coin", "LEAN", "https://example.com/lean.json");
    let mint_key = mint.pubkey();
    let mut ixs = vec![];
    // the mint: space for the metadata pointer (and a permanent delegate, for the attack); rent for
    // the metadata too, which Token-2022 appends when it is written
    let base = 234 + if o.permanent_delegate { 36 } else { 0 };
    let full = base + 4 + 32 + 32 + 4 + name.len() + 4 + symbol.len() + 4 + uri.len() + 4;
    ixs.push(create_account(creator, &mint_key, c.rent(full), base as u64, &TOKEN_2022));
    let mut ptr = vec![39u8, 0];
    if o.pointer_authority { ptr.extend_from_slice(creator.as_ref()) } else { ptr.extend_from_slice(&[0; 32]) }
    ptr.extend_from_slice(mint_key.as_ref());
    ixs.push(Instruction { program_id: TOKEN_2022, accounts: vec![AccountMeta::new(mint_key, false)], data: ptr });
    if o.permanent_delegate {
        let mut d = vec![35u8];
        d.extend_from_slice(creator.as_ref());
        ixs.push(Instruction { program_id: TOKEN_2022, accounts: vec![AccountMeta::new(mint_key, false)], data: d });
    }
    let mut im = vec![20u8, o.decimals.unwrap_or(DECIMALS)];
    im.extend_from_slice(creator.as_ref());
    if o.freeze_authority { im.push(1); im.extend_from_slice(creator.as_ref()) } else { im.push(0) }
    ixs.push(Instruction { program_id: TOKEN_2022, accounts: vec![AccountMeta::new(mint_key, false)], data: im });
    // the metadata, written by the mint authority, then its update authority dropped
    let mut md = META_INIT.to_vec();
    borsh_str(&mut md, name);
    borsh_str(&mut md, symbol);
    borsh_str(&mut md, uri);
    ixs.push(Instruction {
        program_id: TOKEN_2022,
        accounts: vec![
            AccountMeta::new(mint_key, false),
            AccountMeta::new_readonly(*creator, false),
            AccountMeta::new_readonly(mint_key, false),
            AccountMeta::new_readonly(*creator, true),
        ],
        data: md,
    });
    if !o.keep_metadata_authority {
        let mut ua = META_AUTH.to_vec();
        ua.extend_from_slice(&[0; 32]);
        ixs.push(Instruction {
            program_id: TOKEN_2022,
            accounts: vec![AccountMeta::new(mint_key, false), AccountMeta::new_readonly(*creator, true)],
            data: ua,
        });
    }
    // the vault: the curve authority's associated token account, holding the whole supply
    let vault_owner = o.vault_owner.unwrap_or(auth);
    ixs.push(create_ata(creator, &vault_owner, &mint_key));
    let vault = ata_address(&vault_owner, &mint_key);
    let mut mt = vec![7u8];
    mt.extend_from_slice(&o.supply.unwrap_or(TOTAL).to_le_bytes());
    ixs.push(Instruction {
        program_id: TOKEN_2022,
        accounts: vec![AccountMeta::new(mint_key, false), AccountMeta::new(vault, false), AccountMeta::new_readonly(*creator, true)],
        data: mt,
    });
    if !o.keep_mint_authority {
        ixs.push(Instruction {
            program_id: TOKEN_2022,
            accounts: vec![AccountMeta::new(mint_key, false), AccountMeta::new_readonly(*creator, true)],
            data: vec![6u8, 0, 0], // SetAuthority(MintTokens, None)
        });
    }
    // the curve, and init
    ixs.push(create_account(creator, &curve.pubkey(), c.rent(CURVE_SIZE), CURVE_SIZE as u64, &c.program));
    ixs.push(init_ix(c, &curve.pubkey(), &auth, &mint_key, &vault, bump.wrapping_sub(o.bump_off.unwrap_or(0)), !o.no_curve_signature,
                     o.token_program.unwrap_or(TOKEN_2022)));
    (ixs, Launch { curve: curve.pubkey(), auth, bump, mint: mint_key, vault })
}

fn init_ix(c: &Chain, curve: &Address, auth: &Address, mint: &Address, vault: &Address, bump: u8, sign: bool, tok: Address) -> Instruction {
    Instruction {
        program_id: c.program,
        accounts: vec![
            if sign { AccountMeta::new(*curve, true) } else { AccountMeta::new(*curve, false) },
            AccountMeta::new(*auth, false),
            AccountMeta::new_readonly(*mint, false),
            AccountMeta::new_readonly(*vault, false),
            AccountMeta::new_readonly(SYSTEM, false),
            AccountMeta::new_readonly(tok, false),
        ],
        data: vec![0u8, bump],
    }
}

fn try_launch(c: &mut Chain, o: &Opts) -> Result<Launch, String> {
    let creator = c.payer.insecure_clone();
    let mint = Keypair::new();
    let curve = Keypair::new();
    let (ixs, l) = launch_ixs(c, &creator.pubkey(), &mint, &curve, o);
    let signers: Vec<&Keypair> = if o.no_curve_signature { vec![&mint] } else { vec![&mint, &curve] };
    if o.no_curve_signature {
        // the curve account is made by its keypair in a transaction of its own; init then runs unsigned
        c.send(&ixs[..ixs.len() - 2], &signers).map_err(|e| format!("setup: {e}"))?;
        c.send(&[ixs[ixs.len() - 2].clone()], &[&curve]).map_err(|e| format!("setup: {e}"))?;
        c.send(&[ixs[ixs.len() - 1].clone()], &[])?;
    } else {
        let n = ixs.len() - 1;
        c.send(&ixs, &signers).map_err(|e| {
            // an attack must be refused by init itself, the last instruction, not by its setup
            assert!(e.starts_with(&format!("InstructionError({n},")), "refused before init: {e}");
            e
        })?;
    }
    Ok(l)
}

/// The size of the launch transaction on the wire (Solana's limit is 1,232 bytes).
fn launch_tx_size(c: &Chain, first_buy: bool) -> usize {
    let creator = c.payer.pubkey();
    let (mint, curve) = (Keypair::new(), Keypair::new());
    let (mut ixs, l) = launch_ixs(c, &creator, &mint, &curve, &Opts::default());
    if first_buy {
        ixs.push(create_ata(&creator, &creator, &l.mint));
        ixs.push(buy_ix(c, &l, &creator, &ata_address(&creator, &l.mint), SOL, 0));
    }
    let msg = Message::new(&ixs, Some(&creator));
    1 + 64 * msg.header.num_required_signatures as usize + msg.serialize().len()
}

fn launch(c: &mut Chain) -> Launch {
    try_launch(c, &Opts::default()).expect("an honest launch fails")
}

struct Trader {
    key: Keypair,
    ata: Address,
}

fn trader(c: &mut Chain, l: &Launch, sol: u64) -> Trader {
    let key = Keypair::new();
    c.svm.airdrop(&key.pubkey(), sol).unwrap();
    let ix = create_ata(&c.payer.pubkey(), &key.pubkey(), &l.mint);
    c.send(&[ix], &[]).expect("the trader's token account is not made");
    let ata = ata_address(&key.pubkey(), &l.mint);
    Trader { key, ata }
}

fn buy_ix(c: &Chain, l: &Launch, buyer: &Address, ata: &Address, max_in: u64, min_out: u64) -> Instruction {
    let mut data = vec![1u8];
    data.extend_from_slice(&max_in.to_le_bytes());
    data.extend_from_slice(&min_out.to_le_bytes());
    Instruction {
        program_id: c.program,
        accounts: vec![
            AccountMeta::new(*buyer, true),
            AccountMeta::new(l.curve, false),
            AccountMeta::new_readonly(l.auth, false),
            AccountMeta::new_readonly(l.mint, false),
            AccountMeta::new(l.vault, false),
            AccountMeta::new(*ata, false),
            AccountMeta::new_readonly(SYSTEM, false),
            AccountMeta::new_readonly(TOKEN_2022, false),
        ],
        data,
    }
}

fn sell_ix(c: &Chain, l: &Launch, seller: &Address, ata: &Address, t: u64, min_out: u64) -> Instruction {
    let mut data = vec![2u8];
    data.extend_from_slice(&t.to_le_bytes());
    data.extend_from_slice(&min_out.to_le_bytes());
    Instruction {
        program_id: c.program,
        accounts: vec![
            AccountMeta::new(*seller, true),
            AccountMeta::new(l.curve, false),
            AccountMeta::new_readonly(l.mint, false),
            AccountMeta::new(l.vault, false),
            AccountMeta::new(*ata, false),
            AccountMeta::new_readonly(TOKEN_2022, false),
        ],
        data,
    }
}

fn buy(c: &mut Chain, l: &Launch, t: &Trader, max_in: u64, min_out: u64) -> Result<u64, String> {
    let ix = buy_ix(c, l, &t.key.pubkey(), &t.ata, max_in, min_out);
    let k = t.key.insecure_clone();
    c.send_as(&k, &[ix], &[])
}

fn sell(c: &mut Chain, l: &Launch, t: &Trader, amount: u64, min_out: u64) -> Result<u64, String> {
    let ix = sell_ix(c, l, &t.key.pubkey(), &t.ata, amount, min_out);
    let k = t.key.insecure_clone();
    c.send_as(&k, &[ix], &[])
}

/// What must hold of every curve after every instruction: the vault holds what was not sold, the
/// curve's lamports are its rent plus its real SOL, and the virtual product is no lower than at launch.
fn check_curve(c: &Chain, l: &Launch) {
    let (r, s) = l.curve_state(c);
    assert!(s <= CAP, "sold past the cap");
    assert_eq!(c.balance(&l.vault), TOTAL - s, "the vault does not hold what was not sold");
    assert_eq!(c.lamports(&l.curve), c.rent(CURVE_SIZE) + r, "the curve's lamports are not rent + real SOL");
    assert!((V0 + r) as u128 * (T0 - s) as u128 >= V0 as u128 * T0 as u128, "the product fell");
}

// ---------------------------------------------------------------- the tests

struct Report {
    passed: usize,
}
impl Report {
    fn ok(&mut self, what: &str) {
        self.passed += 1;
        println!("  ok  {what}");
    }
    fn refused(&mut self, what: &str, r: Result<impl std::fmt::Debug, String>) {
        assert!(r.is_err(), "{what}: was accepted, must be refused");
        if std::env::var("SHOW").is_ok() { println!("      {}", r.as_ref().unwrap_err()); }
        self.ok(&format!("refused: {what}"));
    }
}

fn test_launch(rep: &mut Report) {
    let mut c = Chain::new();
    let mut clk = c.svm.get_sysvar::<Clock>();
    clk.unix_timestamp = 1_764_500_000;
    c.svm.set_sysvar::<Clock>(&clk);
    let l = launch(&mut c);
    let d = c.data(&l.curve);
    assert_eq!(&d[0..8], b"LNCHCRV1");
    assert_eq!(d[8], l.bump);
    assert_eq!(&d[16..48], l.mint.as_ref());
    assert_eq!(&d[48..80], l.vault.as_ref());
    assert_eq!(l.curve_state(&c), (0, 0));
    assert_eq!(c.u64_at(&l.curve, 96) as i64, 1_764_500_000, "createdAt is not the clock's time");
    let m = c.data(&l.mint);
    assert_eq!(&m[0..4], &[0, 0, 0, 0], "the mint still has a mint authority");
    assert_eq!(u64::from_le_bytes(m[36..44].try_into().unwrap()), TOTAL);
    assert_eq!(&m[46..50], &[0, 0, 0, 0], "the mint has a freeze authority");
    assert_eq!(c.balance(&l.vault), TOTAL);
    check_curve(&c, &l);
    println!("      launch transaction: {} bytes; with the creator's first buy: {} bytes (limit 1232)",
             launch_tx_size(&c, false), launch_tx_size(&c, true));
    rep.ok("an honest launch in one transaction: no mint, freeze or metadata authority, whole supply in the vault");

    let mut c2 = Chain::new();
    let l2 = launch(&mut c2);
    let curve_kp_reinit = init_ix(&c2, &l2.curve, &l2.auth, &l2.mint, &l2.vault, l2.bump, false, TOKEN_2022);
    rep.refused("a second init of the same curve", c2.send(&[curve_kp_reinit], &[]));
}

fn test_init_attacks(rep: &mut Report) {
    let cases: Vec<(&str, Opts)> = vec![
        ("a mint whose creator keeps the mint authority", Opts { keep_mint_authority: true, ..Default::default() }),
        ("a mint with a freeze authority", Opts { freeze_authority: true, ..Default::default() }),
        ("metadata whose creator keeps the update authority", Opts { keep_metadata_authority: true, ..Default::default() }),
        ("a metadata pointer with an authority", Opts { pointer_authority: true, ..Default::default() }),
        ("a mint with a permanent delegate", Opts { permanent_delegate: true, ..Default::default() }),
        ("less than the whole supply", Opts { supply: Some(TOTAL - 1), ..Default::default() }),
        ("more than the whole supply", Opts { supply: Some(TOTAL + 1), ..Default::default() }),
        ("a mint with 9 decimals", Opts { decimals: Some(9), ..Default::default() }),
        ("a vault the creator owns", Opts { vault_owner: Some(Address::new_unique()), ..Default::default() }),
        ("an init without the curve's signature", Opts { no_curve_signature: true, ..Default::default() }),
        ("an init naming classic SPL Token", Opts { token_program: Some(TOKEN), ..Default::default() }),
    ];
    for (what, o) in cases {
        let mut c = Chain::new();
        rep.refused(what, try_launch(&mut c, &o));
    }
    // another bump than the canonical one: the authority it would sign for is not the one named
    let mut c = Chain::new();
    rep.refused("an init with a bump that does not make the authority", try_launch(&mut c, &Opts { bump_off: Some(1), ..Default::default() }));
    // a vault owned by an address of the program's that is not this curve's authority
    let mut c = Chain::new();
    let other = Address::find_program_address(&[b"curv", Address::new_unique().as_ref()], &c.program).0;
    rep.refused("a vault of another curve's authority", try_launch(&mut c, &Opts { vault_owner: Some(other), ..Default::default() }));
}

fn test_buy_sell(rep: &mut Report) {
    let mut c = Chain::new();
    let l = launch(&mut c);
    let a = trader(&mut c, &l, 100 * SOL);
    let before = c.lamports(&a.key.pubkey());

    // 1 SOL buys exactly the formula's tokens
    let (cost, out) = buy_math(0, 0, SOL);
    assert_eq!((cost, out), (SOL, 34_612_903_225_806));
    let cu = buy(&mut c, &l, &a, SOL, out).expect("a 1 SOL buy fails");
    assert_eq!(c.balance(&a.ata), out);
    assert_eq!(l.curve_state(&c), (SOL, out));
    assert_eq!(before - c.lamports(&a.key.pubkey()), SOL + 5000, "the buyer paid more than cost + fee");
    check_curve(&c, &l);
    rep.ok(&format!("buy 1 SOL -> {out} base units, exactly the formula ({cu} CU)"));

    // sell half back
    let half = out / 2;
    let pay = sell_math(SOL, out, half);
    let lam = c.lamports(&a.key.pubkey());
    let cu = sell(&mut c, &l, &a, half, pay).expect("selling half fails");
    assert_eq!(c.lamports(&a.key.pubkey()), lam + pay - 5000);
    assert_eq!(c.balance(&a.ata), out - half);
    check_curve(&c, &l);
    rep.ok(&format!("sell half -> {pay} lamports, exactly the formula ({cu} CU)"));

    // sell the rest: everything back, the curve holds no real SOL beyond rounding
    let rest = out - half;
    let (r, s) = l.curve_state(&c);
    let pay = sell_math(r, s, rest);
    sell(&mut c, &l, &a, rest, 0).expect("selling the rest fails");
    let (r2, s2) = l.curve_state(&c);
    assert_eq!(s2, 0);
    assert_eq!(r2, r - pay);
    assert!(r2 < 10, "a round trip left more than rounding in the curve: {r2}");
    check_curve(&c, &l);
    let lost = before - c.lamports(&a.key.pubkey());
    assert!(lost <= 3 * 5000 + 10, "a round trip cost more than fees and rounding: {lost}");
    rep.ok(&format!("round trip: bought and sold everything back, lost {lost} lamports (fees + {r2} rounding)"));
}

fn test_edges(rep: &mut Report) {
    let mut c = Chain::new();
    let l = launch(&mut c);
    let a = trader(&mut c, &l, 1000 * SOL);
    let b = trader(&mut c, &l, 10 * SOL);

    rep.refused("a buy of 0 lamports", buy(&mut c, &l, &a, 0, 0));
    rep.refused("a buy below its minimum out", buy(&mut c, &l, &a, SOL, buy_math(0, 0, SOL).1 + 1));
    rep.refused("a buy offering u64::MAX lamports (the sum overflows, refused cleanly)", buy(&mut c, &l, &a, u64::MAX, 0));
    rep.refused("a sell of 0 tokens", sell(&mut c, &l, &b, 0, 0));
    rep.refused("a sell by someone holding none", sell(&mut c, &l, &b, 1_000_000, 0));

    buy(&mut c, &l, &b, SOL, 0).unwrap();
    let held = c.balance(&b.ata);
    rep.refused("a sell of more than held", sell(&mut c, &l, &b, held + 1, 0));
    rep.refused("a sell above its minimum out", sell(&mut c, &l, &b, held, SOL));
    check_curve(&c, &l);

    // the last tokens: a buy of 1,000 SOL takes exactly what is left, for what it costs
    let (r, s) = l.curve_state(&c);
    let (cost, out) = buy_math(r, s, 1000 * SOL);
    assert_eq!(out, CAP - s);
    let lam = c.lamports(&a.key.pubkey());
    buy(&mut c, &l, &a, 1000 * SOL, out).expect("the buy that sells out fails");
    assert_eq!(lam - c.lamports(&a.key.pubkey()), cost + 5000, "the last buy was charged more than its cost");
    assert_eq!(l.curve_state(&c).1, CAP);
    check_curve(&c, &l);
    let raised = l.curve_state(&c).0;
    rep.ok(&format!("sell-out: the last buy took exactly the {out} left for {cost} lamports; raised {:.3} SOL", raised as f64 / SOL as f64));
    rep.refused("a buy after the curve sold out", buy(&mut c, &l, &b, SOL, 0));

    // after the sell-out, sells still work, and everyone can sell everything back
    let pay_b = { let (r, s) = l.curve_state(&c); sell_math(r, s, held) };
    sell(&mut c, &l, &b, held, pay_b).expect("a sell after sell-out fails");
    let all = c.balance(&a.ata);
    sell(&mut c, &l, &a, all, 0).expect("selling all after sell-out fails");
    assert_eq!(l.curve_state(&c).1, 0);
    assert!(l.curve_state(&c).0 < 10);
    check_curve(&c, &l);
    rep.ok("after sell-out: sells still work, and selling everything back is paid in full");
}

fn test_wrong_accounts(rep: &mut Report) {
    let mut c = Chain::new();
    let l = launch(&mut c);
    let other = launch(&mut c);
    let a = trader(&mut c, &l, 100 * SOL);
    buy(&mut c, &l, &a, SOL, 0).unwrap();
    let k = a.key.insecure_clone();
    let me = a.key.pubkey();

    let swap = |mut ix: Instruction, i: usize, key: Address| { ix.accounts[i].pubkey = key; ix };
    let base_buy = buy_ix(&c, &l, &me, &a.ata, SOL, 0);
    let base_sell = sell_ix(&c, &l, &me, &a.ata, 1_000_000, 0);

    let cases: Vec<(&str, Instruction)> = vec![
        ("buy: another curve's mint", swap(base_buy.clone(), 3, other.mint)),
        ("buy: another curve's vault", swap(base_buy.clone(), 4, other.vault)),
        ("buy: another curve's authority", swap(base_buy.clone(), 2, other.auth)),
        ("buy: a fake system program", swap(base_buy.clone(), 6, Address::new_unique())),
        ("buy: classic SPL Token as the token program", swap(base_buy.clone(), 7, TOKEN)),
        ("buy: the vault as the buyer's token account (a duplicate)", swap(base_buy.clone(), 5, l.vault)),
        ("buy: a curve account not of this program", swap(base_buy.clone(), 1, Address::new_unique())),
        ("sell: another curve's vault", swap(base_sell.clone(), 3, other.vault)),
        ("sell: another curve's mint", swap(base_sell.clone(), 2, other.mint)),
        ("sell: a fake token program", swap(base_sell.clone(), 5, Address::new_unique())),
        ("sell: the seller as the curve (a duplicate)", swap(base_sell.clone(), 1, me)),
        ("sell: the vault as the seller's token account", swap(base_sell.clone(), 4, l.vault)),
    ];
    for (what, ix) in cases {
        rep.refused(what, c.send_as(&k, &[ix], &[]));
    }
    // a sell naming the other curve: its vault, its mint, the same tokens... from a holder of this one
    let mut ix = sell_ix(&c, &other, &me, &a.ata, 1_000_000, 0);
    ix.accounts[4].pubkey = a.ata;
    rep.refused("sell: this curve's tokens into another curve", c.send_as(&k, &[ix], &[]));

    // wrong signers
    let thief = Keypair::new();
    c.svm.airdrop(&thief.pubkey(), SOL).unwrap();
    let mut ix = sell_ix(&c, &l, &me, &a.ata, 1_000_000, 0);
    ix.accounts[0].is_signer = false;
    rep.refused("sell: the holder not signing (a thief pays the fee)", c.send_as(&thief, &[ix], &[]));
    let mut ix = buy_ix(&c, &l, &me, &a.ata, SOL, 0);
    ix.accounts[0].is_signer = false;
    rep.refused("buy: the buyer not signing", c.send_as(&thief, &[ix], &[]));
    let ix = sell_ix(&c, &l, &thief.pubkey(), &a.ata, 1_000_000, 0);
    rep.refused("sell: someone else's token account", c.send_as(&thief, &[ix], &[]));
    // too few or too many accounts, unknown instruction
    let mut ix = buy_ix(&c, &l, &me, &a.ata, SOL, 0);
    ix.accounts.pop();
    rep.refused("buy: an account missing", c.send_as(&k, &[ix], &[]));
    let mut ix = sell_ix(&c, &l, &me, &a.ata, 1, 0);
    ix.data = vec![4u8];
    rep.refused("an unknown instruction", c.send_as(&k, &[ix], &[]));
    let mut ix = sell_ix(&c, &l, &me, &a.ata, 1, 0);
    ix.data.truncate(9);
    rep.refused("sell: instruction data too short", c.send_as(&k, &[ix], &[]));
    check_curve(&c, &l);
    check_curve(&c, &other);
}

/// Four traders, 1,500 random buys and sells, the curve checked after each; at the end everyone sells
/// everything back and is paid.
fn test_random(rep: &mut Report) {
    let mut c = Chain::new();
    let l = launch(&mut c);
    let ts: Vec<Trader> = (0..4).map(|_| trader(&mut c, &l, 200 * SOL)).collect();
    let mut seed: u64 = 0x9e3779b97f4a7c15;
    let mut rnd = |n: u64| { seed ^= seed << 13; seed ^= seed >> 7; seed ^= seed << 17; seed % n.max(1) };
    let (mut buys, mut sells) = (0, 0);
    for _ in 0..1500 {
        let t = &ts[rnd(4) as usize];
        let (r, s) = l.curve_state(&c);
        if rnd(2) == 0 {
            let amt = 1 + rnd(5 * SOL);
            let (_, out) = buy_math(r, s, amt);
            if s < CAP && out > 0 && buy(&mut c, &l, t, amt, out).is_ok() {
                buys += 1;
            }
        } else {
            let held = c.balance(&t.ata);
            if held > 0 {
                let amt = 1 + rnd(held);
                let pay = sell_math(r, s, amt);
                if pay > 0 {
                    sell(&mut c, &l, t, amt, pay).expect("a sell of tokens held was refused");
                    sells += 1;
                }
            }
        }
        check_curve(&c, &l);
    }
    for t in &ts {
        let held = c.balance(&t.ata);
        if held > 0 {
            let (r, s) = l.curve_state(&c);
            let pay = sell_math(r, s, held);
            assert!(pay <= r, "a final sell would pay more than the curve holds");
            if pay > 0 {
                sell(&mut c, &l, t, held, pay).expect("a final sell-everything was refused");
            }
        }
    }
    check_curve(&c, &l);
    rep.ok(&format!("random run: {buys} buys, {sells} sells by 4 traders, the curve checked after each; all sold back and paid (left: {} lamports of rounding)", l.curve_state(&c).0));
}

// ---------------------------------------------------------------- graduation into Lean AMM

const AMM: Address = address!("AMXwyCL9aEBrbEWdMEi1ro89VCwPhNrQPdeRkGCf9n8E");
const NATIVE_MINT: Address = address!("So11111111111111111111111111111111111111112");

fn ata_of(owner: &Address, mint: &Address, prog: &Address) -> Address {
    Address::find_program_address(&[owner.as_ref(), prog.as_ref(), mint.as_ref()], &ATA).0
}
fn create_ata_with(payer: &Address, owner: &Address, mint: &Address, prog: Address) -> Instruction {
    Instruction {
        program_id: ATA,
        accounts: vec![
            AccountMeta::new(*payer, true),
            AccountMeta::new(ata_of(owner, mint, &prog), false),
            AccountMeta::new_readonly(*owner, false),
            AccountMeta::new_readonly(*mint, false),
            AccountMeta::new_readonly(SYSTEM, false),
            AccountMeta::new_readonly(prog, false),
        ],
        data: vec![1],
    }
}
/// SPL Token `InitializeMint2`, no freeze authority.
fn init_mint2(mint: &Address, authority: &Address, decimals: u8) -> Instruction {
    let mut data = vec![20u8, decimals];
    data.extend_from_slice(authority.as_ref());
    data.push(0);
    Instruction { program_id: TOKEN, accounts: vec![AccountMeta::new(*mint, false)], data }
}
/// `TransferChecked` of the launch's token (Token-2022).
fn transfer_tokens(l: &Launch, from: &Address, to: &Address, owner: &Address, amount: u64) -> Instruction {
    let mut data = vec![12u8];
    data.extend_from_slice(&amount.to_le_bytes());
    data.push(DECIMALS);
    Instruction {
        program_id: TOKEN_2022,
        accounts: vec![
            AccountMeta::new(*from, false),
            AccountMeta::new_readonly(l.mint, false),
            AccountMeta::new(*to, false),
            AccountMeta::new_readonly(*owner, true),
        ],
        data,
    }
}

/// The accounts a graduation needs, made as the web app makes them: the pool (a new keypair, owned by
/// Lean AMM), the LP mint (minted by the pool's authority), the pool's two vaults, and the curve
/// authority's wrapped-SOL and LP accounts.
struct Grad {
    pool: Keypair,
    pool_auth: Address,
    pool_bump: u8,
    lp_mint: Address,
    vault_a: Address,
    vault_b: Address,
    wsol: Address,
    lp: Address,
}

fn grad_prep(c: &mut Chain, l: &Launch) -> Grad {
    let pool = Keypair::new();
    let lp = Keypair::new();
    let (pool_auth, pool_bump) = Address::find_program_address(&[b"auth".as_ref(), pool.pubkey().as_ref()], &AMM);
    let p = c.payer.pubkey();
    let ixs = vec![
        create_account(&p, &pool.pubkey(), c.rent(256), 256, &AMM),
        create_account(&p, &lp.pubkey(), c.rent(82), 82, &TOKEN),
        init_mint2(&lp.pubkey(), &pool_auth, 6),
        create_ata_with(&p, &pool_auth, &l.mint, TOKEN_2022),
        create_ata_with(&p, &pool_auth, &NATIVE_MINT, TOKEN),
    ];
    c.send(&ixs, &[&pool, &lp]).expect("the pool's accounts are not made");
    let ixs = vec![
        create_ata_with(&p, &l.auth, &NATIVE_MINT, TOKEN),
        create_ata_with(&p, &l.auth, &lp.pubkey(), TOKEN),
    ];
    c.send(&ixs, &[]).expect("the curve's wrapped-SOL and LP accounts are not made");
    Grad {
        vault_a: ata_of(&pool_auth, &l.mint, &TOKEN_2022),
        vault_b: ata_of(&pool_auth, &NATIVE_MINT, &TOKEN),
        wsol: ata_of(&l.auth, &NATIVE_MINT, &TOKEN),
        lp: ata_of(&l.auth, &lp.pubkey(), &TOKEN),
        lp_mint: lp.pubkey(),
        pool,
        pool_auth,
        pool_bump,
    }
}

fn graduate_ix(c: &Chain, l: &Launch, g: &Grad) -> Instruction {
    Instruction {
        program_id: c.program,
        accounts: vec![
            AccountMeta::new(g.pool.pubkey(), true),
            AccountMeta::new(g.pool_auth, false),
            AccountMeta::new(l.curve, false),
            AccountMeta::new(l.auth, false),
            AccountMeta::new_readonly(l.mint, false),
            AccountMeta::new_readonly(NATIVE_MINT, false),
            AccountMeta::new(g.vault_a, false),
            AccountMeta::new(g.vault_b, false),
            AccountMeta::new(g.lp_mint, false),
            AccountMeta::new(l.vault, false),
            AccountMeta::new(g.wsol, false),
            AccountMeta::new(g.lp, false),
            AccountMeta::new_readonly(SYSTEM, false),
            AccountMeta::new_readonly(TOKEN, false),
            AccountMeta::new_readonly(TOKEN_2022, false),
            AccountMeta::new_readonly(AMM, false),
        ],
        data: vec![3, g.pool_bump],
    }
}

fn graduate(c: &mut Chain, l: &Launch, g: &Grad) -> Result<u64, String> {
    let ix = graduate_ix(c, l, g);
    let pool = g.pool.insecure_clone();
    c.send(&[ix], &[&pool])
}

/// One buyer takes every token the curve still sells.
fn sell_out(c: &mut Chain, l: &Launch) -> Trader {
    let t = trader(c, l, 200 * SOL);
    let (r, s) = l.curve_state(c);
    let (_, out) = buy_math(r, s, 100 * SOL);
    assert_eq!(out, CAP - s);
    buy(c, l, &t, 100 * SOL, out).expect("the last buy is refused");
    assert_eq!(l.curve_state(c).1, CAP);
    t
}

/// Lean AMM `Swap` of the launch's token for wrapped SOL.
fn amm_sell_ix(l: &Launch, g: &Grad, user: &Address, from: &Address, to: &Address, amount: u64, min_out: u64) -> Instruction {
    let mut data = vec![2u8, 0];
    data.extend_from_slice(&amount.to_le_bytes());
    data.extend_from_slice(&min_out.to_le_bytes());
    Instruction {
        program_id: AMM,
        accounts: vec![
            AccountMeta::new_readonly(*user, true),
            AccountMeta::new(g.pool.pubkey(), false),
            AccountMeta::new_readonly(g.pool_auth, false),
            AccountMeta::new_readonly(l.mint, false),
            AccountMeta::new_readonly(NATIVE_MINT, false),
            AccountMeta::new(g.vault_a, false),
            AccountMeta::new(g.vault_b, false),
            AccountMeta::new(*from, false),
            AccountMeta::new(*to, false),
            AccountMeta::new_readonly(TOKEN_2022, false),
            AccountMeta::new_readonly(TOKEN, false),
        ],
        data,
    }
}

fn test_graduation(rep: &mut Report) {
    let mut c = Chain::new();
    let l = launch(&mut c);
    let a = trader(&mut c, &l, 50 * SOL);
    buy(&mut c, &l, &a, 10 * SOL, 1).unwrap();
    let g = grad_prep(&mut c, &l);
    rep.refused("graduate before every token is sold", graduate(&mut c, &l, &g));

    let b = sell_out(&mut c, &l);
    check_curve(&c, &l);
    let (r, s) = l.curve_state(&c);
    assert!(r >= 85_005_359_057, "less SOL at sell-out than Math.sold_out_sol allows");

    // what graduation must refuse
    let k = c.payer.insecure_clone();
    let mallory = Keypair::new();
    c.svm.airdrop(&mallory.pubkey(), SOL).unwrap();
    c.send(&[create_ata_with(&k.pubkey(), &mallory.pubkey(), &NATIVE_MINT, TOKEN),
             create_ata_with(&k.pubkey(), &mallory.pubkey(), &g.lp_mint, TOKEN)], &[]).unwrap();
    let pool = g.pool.insecure_clone();
    let mut ix = graduate_ix(&c, &l, &g);
    ix.accounts[10].pubkey = ata_of(&mallory.pubkey(), &NATIVE_MINT, &TOKEN);
    rep.refused("the SOL into someone else's wrapped-SOL account", c.send(&[ix], &[&pool]));
    let mut ix = graduate_ix(&c, &l, &g);
    ix.accounts[11].pubkey = ata_of(&mallory.pubkey(), &g.lp_mint, &TOKEN);
    rep.refused("the LP tokens to someone else's account", c.send(&[ix], &[&pool]));
    let mut ix = graduate_ix(&c, &l, &g);
    ix.accounts[15].pubkey = c.program;
    rep.refused("a program that is not Lean AMM", c.send(&[ix], &[&pool]));
    let fake = Keypair::new();
    c.send(&[create_account(&k.pubkey(), &fake.pubkey(), c.rent(82), 82, &TOKEN), init_mint2(&fake.pubkey(), &k.pubkey(), 9)], &[&fake]).unwrap();
    let mut ix = graduate_ix(&c, &l, &g);
    ix.accounts[5].pubkey = fake.pubkey();
    rep.refused("a mint that is not wrapped SOL", c.send(&[ix], &[&pool]));
    let other = launch(&mut c);
    let mut ix = graduate_ix(&c, &l, &g);
    ix.accounts[9].pubkey = other.vault;
    rep.refused("another curve's vault", c.send(&[ix], &[&pool]));
    let mut ix = graduate_ix(&c, &l, &g);
    ix.accounts[0].is_signer = false;
    rep.refused("a pool that does not sign", c.send(&[ix], &[]));
    check_curve(&c, &l);

    // someone sends tokens to the vault first: it must not block graduation (they go into the pool)
    let gift = 1_234_567u64;
    c.send_as(&a.key.insecure_clone(), &[transfer_tokens(&l, &a.ata, &l.vault, &a.key.pubkey(), gift)], &[]).unwrap();
    let tokens = c.balance(&l.vault);
    assert_eq!(tokens, TOTAL - CAP + gift);

    let cu = graduate(&mut c, &l, &g).expect("an honest graduation is refused");
    let d = c.data(&l.curve);
    assert_eq!(d[9], 1, "the curve is not marked graduated");
    assert_eq!(l.curve_state(&c), (0, s), "realSol is not 0 or sold changed");
    assert_eq!(c.lamports(&l.curve), c.rent(CURVE_SIZE), "the curve kept SOL besides its rent");
    assert_eq!(c.balance(&l.vault), 0, "tokens were left in the vault");
    assert_eq!(c.balance(&g.vault_a), tokens, "the pool did not get every token");
    assert_eq!(c.balance(&g.vault_b), r, "the pool did not get all the SOL");
    let pd = c.data(&g.pool.pubkey());
    assert_eq!(&pd[0..8], b"LEANAMM1");
    assert_eq!(u16::from_le_bytes([pd[12], pd[13]]), 0, "the pool has a fee");
    assert_eq!(&pd[16..48], l.mint.as_ref());
    assert_eq!(&pd[48..80], NATIVE_MINT.as_ref());
    assert_eq!(c.u64_at(&g.pool.pubkey(), 208), tokens);
    assert_eq!(c.u64_at(&g.pool.pubkey(), 216), r);
    assert_eq!(c.balance(&g.lp), 0, "LP tokens were left");
    assert_eq!(c.u64_at(&g.lp_mint, 36), 0, "LP tokens exist: someone could take the liquidity out");
    // the pool opens at the curve's last price
    let curve_px = (V0 + r) as f64 / (T0 - s) as f64;
    let pool_px = r as f64 / tokens as f64;
    assert!(((pool_px - curve_px) / curve_px).abs() < 1e-4, "the pool's price is not the curve's last price");
    rep.ok(&format!("graduation: {:.4} SOL and {:.1}M tokens into a 0%-fee Lean AMM pool, every LP token burnt, the curve closed ({cu} CU)",
                    r as f64 / SOL as f64, tokens as f64 / 1e12));
    rep.ok(&format!("the pool opens at the curve's last price ({:.4e} vs {:.4e} SOL per token unit)", pool_px, curve_px));
    rep.ok("tokens sent to the vault before graduating go into the pool and do not block it");

    rep.refused("a second graduation", { let g2 = grad_prep(&mut c, &l); graduate(&mut c, &l, &g2) });
    rep.refused("a buy after graduation", buy(&mut c, &l, &a, SOL, 1));
    let held = c.balance(&b.ata);
    rep.refused("a sell back to the curve after graduation", sell(&mut c, &l, &b, held / 2, 0));

    // the token trades on Lean AMM: the last buyer sells some there
    let bk = b.key.insecure_clone();
    c.send(&[create_ata_with(&k.pubkey(), &bk.pubkey(), &NATIVE_MINT, TOKEN)], &[]).unwrap();
    let to = ata_of(&bk.pubkey(), &NATIVE_MINT, &TOKEN);
    let amt = held / 10;
    let want = mul_div(amt, r, tokens + amt);
    c.send_as(&bk, &[amm_sell_ix(&l, &g, &bk.pubkey(), &b.ata, &to, amt, want)], &[]).expect("a swap on the graduated pool is refused");
    assert_eq!(c.balance(&to), want, "the swap did not pay the pool's formula");
    rep.ok(&format!("the graduated token trades on Lean AMM: {:.1}M tokens sold for {:.4} SOL, as x·y = k says",
                    amt as f64 / 1e12, want as f64 / SOL as f64));
}

fn main() {
    let mut rep = Report { passed: 0 };
    println!("launch");
    test_launch(&mut rep);
    println!("init must refuse");
    test_init_attacks(&mut rep);
    println!("buy and sell");
    test_buy_sell(&mut rep);
    println!("edges");
    test_edges(&mut rep);
    println!("wrong accounts and signers");
    test_wrong_accounts(&mut rep);
    println!("random");
    test_random(&mut rep);
    println!("graduation");
    test_graduation(&mut rep);
    println!("\nall {} checks passed", rep.passed);
}
