#![no_main]
//! Random operation sequences against the oracle, including ones the honest
//! scripts never send: bad or missing signatures, a wrong attempt number,
//! unknown labels, attested-only anchors, extreme timestamps. After every
//! operation the oracle's invariants must hold, and a call that is correctly
//! signed must end in success or a contract error, never a host failure.
use ed25519_dalek::{Signer, SigningKey};
use fp_oracle::{Oracle, OracleClient};
use fp_types::{
    canonical_claim, claim_message, effective_status, live_vintage, voided_count, Anchor,
    AttestorSig, PeriodState, Policy, Resolution, Status, Tier, Vintage, VintageInput,
};
use libfuzzer_sys::fuzz_target;
use sha2::{Digest, Sha256};
use soroban_sdk::{
    testutils::{
        arbitrary::{arbitrary, Arbitrary},
        Address as _, Ledger as _,
    },
    token::{StellarAssetClient, TokenClient},
    vec, Address, Bytes, BytesN, Env, Symbol, Vec,
};

const T0: u64 = 1_797_000_000;
const WINDOW: u64 = 3_600;
const GRACE: u64 = 7_200;
const BOND: i128 = 5_000_000;
const PERIOD: u32 = 20263;
/// Index 3 is not a label of the series.
const LABELS: [&str; 4] = ["ADV", "SECOND", "THIRD", "BOGUS"];

#[derive(Arbitrary, Debug)]
enum Op {
    Propose {
        label: u8,
        value: i64,
        released_back: u32,
        posted_after: u32,
        attested_only: bool,
        doc: u8,
        /// Bit i set: attestor i signs (indices 0..3; bit 3 adds an unknown index 3).
        signers: u8,
        wrong_attempt: bool,
        corrupt: Option<u8>,
    },
    Challenge {
        label: u8,
    },
    Rule {
        label: u8,
        keep: bool,
    },
    Skip {
        label: u8,
    },
    Advance {
        seconds: u16,
    },
}

#[derive(Arbitrary, Debug)]
struct Input {
    ops: std::vec::Vec<Op>,
}

fn key(i: u32) -> SigningKey {
    let seed: [u8; 32] = Sha256::digest(format!("first-print fuzz attestor {i}").as_bytes()).into();
    SigningKey::from_bytes(&seed)
}

struct World {
    env: Env,
    id: Address,
    client: OracleClient<'static>,
    token: Address,
    keys: std::vec::Vec<SigningKey>,
    series: Symbol,
}

fn world() -> World {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger()
        .set_network_id(Sha256::digest(b"Test SDF Network ; September 2015").into());
    env.ledger().set_timestamp(T0);
    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let keys: std::vec::Vec<SigningKey> = (0..3).map(key).collect();
    let mut pubkeys = Vec::new(&env);
    for k in &keys {
        pubkeys.push_back(BytesN::from_array(&env, &k.verifying_key().to_bytes()));
    }
    let id = env.register(
        Oracle,
        (admin, pubkeys, 2u32, WINDOW, sac.address(), BOND, GRACE),
    );
    let client = OracleClient::new(&env, &id);
    let series = Symbol::new(&env, "US_REAL_GDP_SAAR");
    client.register_series(
        &series,
        &Symbol::new(&env, "pct"),
        &1,
        &vec![
            &env,
            Symbol::new(&env, "ADV"),
            Symbol::new(&env, "SECOND"),
            Symbol::new(&env, "THIRD"),
        ],
    );
    World {
        env,
        id,
        client,
        token: sac.address(),
        keys,
        series,
    }
}

fn label(w: &World, i: u8) -> Symbol {
    Symbol::new(&w.env, LABELS[(i % 4) as usize])
}

/// Applies one operation. Returns false when a correctly formed call ended in
/// a host failure instead of success or a contract error.
fn apply(w: &World, op: &Op) -> bool {
    match *op {
        Op::Propose {
            label: l,
            value,
            released_back,
            posted_after,
            attested_only,
            doc,
            signers,
            wrong_attempt,
            corrupt,
        } => {
            let env = &w.env;
            let now = env.ledger().timestamp();
            let released_at = now.saturating_sub(released_back as u64);
            let anchor = if attested_only {
                Anchor {
                    tier: Tier::AttestedOnly,
                    tx_hash: BytesN::from_array(env, &[0; 32]),
                    ledger: 0,
                    posted_at: 0,
                }
            } else {
                Anchor {
                    tier: Tier::GovAnchored,
                    tx_hash: BytesN::from_array(env, &[doc ^ 0xff; 32]),
                    ledger: 65_000_000,
                    posted_at: released_at.saturating_add(posted_after as u64),
                }
            };
            let v = VintageInput {
                label: label(w, l),
                value: value as i128,
                released_at,
                doc_sha256: BytesN::from_array(env, &[doc; 32]),
                anchor,
                extractor: env
                    .crypto()
                    .sha256(&Bytes::from_slice(env, b"bea-gdp-headline/1"))
                    .into(),
            };
            let state = w.client.period(&w.series, &PERIOD);
            let attempt = voided_count(&state, &v.label) + wrong_attempt as u32;
            let claim = canonical_claim(
                env,
                &env.ledger().network_id(),
                &w.id,
                &w.series,
                PERIOD,
                attempt,
                &v,
            );
            let msg = claim_message(env, &claim).to_array();
            let mut sigs = Vec::new(env);
            for i in 0..4u32 {
                if signers & (1 << i) == 0 {
                    continue;
                }
                let signer = &w.keys[(i % 3) as usize];
                let mut sig = signer.sign(&msg).to_bytes();
                if let Some(b) = corrupt {
                    sig[(b % 64) as usize] ^= 1;
                }
                sigs.push_back(AttestorSig {
                    index: i,
                    sig: BytesN::from_array(env, &sig),
                });
            }
            let well_formed = !wrong_attempt && corrupt.is_none() && signers & 0b1000 == 0;
            match w.client.try_propose(&w.series, &PERIOD, &v, &sigs) {
                Ok(Ok(())) | Err(Ok(_)) => true,
                // ed25519 verification traps on a bad signature: expected
                // only when the input was deliberately malformed.
                Ok(Err(_)) | Err(Err(_)) => !well_formed,
            }
        }
        Op::Challenge { label: l } => {
            let c = Address::generate(&w.env);
            StellarAssetClient::new(&w.env, &w.token).mint(&c, &BOND);
            let reason = BytesN::from_array(&w.env, &[9; 32]);
            matches!(
                w.client
                    .try_challenge(&c, &w.series, &PERIOD, &label(w, l), &reason),
                Ok(Ok(())) | Err(Ok(_))
            )
        }
        Op::Rule { label: l, keep } => matches!(
            w.client
                .try_resolve_dispute(&w.series, &PERIOD, &label(w, l), &keep),
            Ok(Ok(())) | Err(Ok(_))
        ),
        Op::Skip { label: l } => matches!(
            w.client.try_skip_label(&w.series, &PERIOD, &label(w, l)),
            Ok(Ok(())) | Err(Ok(_))
        ),
        Op::Advance { seconds } => {
            let t = w.env.ledger().timestamp();
            w.env.ledger().set_timestamp(t + seconds as u64);
            true
        }
    }
}

fn expected_label(state: &PeriodState, l: &Symbol, now: u64) -> Resolution {
    if state.skipped.contains(l) {
        return Resolution::Unavailable;
    }
    match live_vintage(state, l) {
        Some((_, v)) if effective_status(&v, now) == Status::Final => {
            Resolution::Ready(v.input.value, v.input.label.clone(), v.input.released_at)
        }
        _ => Resolution::Pending,
    }
}

fn check(w: &World, before: &[Vintage], state: &PeriodState) {
    let now = w.env.ledger().timestamp();
    assert!(
        state.vintages.len() as usize >= before.len(),
        "a record disappeared"
    );
    for (i, old) in before.iter().enumerate() {
        let new = state.vintages.get(i as u32).unwrap();
        assert_eq!(new.input, old.input, "a record was rewritten");
        if matches!(old.status, Status::Voided | Status::Final) {
            assert_eq!(new.status, old.status, "a settled record changed status");
        }
    }
    for l in &LABELS[..3] {
        let l = Symbol::new(&w.env, l);
        let (mut live, mut voided) = (0, 0u32);
        for v in state.vintages.iter().filter(|v| v.input.label == l) {
            assert_eq!(v.attempt, voided, "attempt is not the voided count");
            if v.status == Status::Voided {
                voided += 1
            } else {
                live += 1
            }
        }
        assert!(live <= 1, "two live records for one label");
        let got = w
            .client
            .resolve(&w.series, &PERIOD, &Policy::Label(l.clone()));
        assert_eq!(got, expected_label(state, &l, now), "Label policy");
    }
    let first = LABELS[..3]
        .iter()
        .map(|l| Symbol::new(&w.env, l))
        .find(|l| !state.skipped.contains(l));
    let want = first.map_or(Resolution::Unavailable, |l| expected_label(state, &l, now));
    assert_eq!(
        w.client.resolve(&w.series, &PERIOD, &Policy::FirstPrint),
        want,
        "FirstPrint policy"
    );
    let disputed = state
        .vintages
        .iter()
        .filter(|v| v.status == Status::Disputed)
        .count() as i128;
    assert_eq!(
        TokenClient::new(&w.env, &w.token).balance(&w.id),
        disputed * BOND,
        "bond escrow"
    );
}

fuzz_target!(|input: Input| {
    let w = world();
    let mut before: std::vec::Vec<Vintage> = std::vec::Vec::new();
    for op in input.ops.iter().take(32) {
        assert!(apply(&w, op), "host failure on a well-formed call: {op:?}");
        let state = w.client.period(&w.series, &PERIOD);
        check(&w, &before, &state);
        before = state.vintages.iter().collect();
    }
});
