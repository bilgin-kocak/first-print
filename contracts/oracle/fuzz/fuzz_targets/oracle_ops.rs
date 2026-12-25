#![no_main]
//! Random operation sequences against the oracle, including ones the honest
//! scripts never send: missing, repeated and broken signatures, an attestor who
//! isn't registered, a claim for another attempt, a label the series doesn't
//! have, a document used twice, releases out of order. After every operation:
//!
//! * a proposal was accepted exactly when two registered attestors signed it
//!   and `model::accepts` allows it, so nothing forged gets through;
//! * no call ended in a host error, except on a signature that doesn't verify;
//! * no record was rewritten, and the bonds held match the open disputes;
//! * readers see what the model shows them, and all three policies answer what
//!   the model answers.
use fp_oracle::{DataKey, Error, Oracle, OracleClient};
use fp_testkit::{attested, gov, model, network_id, pubkeys, test_key, Claim, SigningKey, TESTNET};
use fp_types::{PeriodState, Policy, Status, Vintage, VintageInput};
use libfuzzer_sys::fuzz_target;
use soroban_sdk::{
    testutils::{
        arbitrary::arbitrary::{self, Arbitrary, Unstructured},
        Address as _, Ledger as _,
    },
    token::{StellarAssetClient, TokenClient},
    Address, BytesN, Env, InvokeError, Symbol, Vec,
};
use std::fmt::Debug;

const T0: u64 = 1_797_000_000;
const WINDOW: u64 = 3_600;
const GRACE: u64 = 7_200;
const BOND: i128 = 5_000_000;
const PERIOD: u32 = 20263;
/// The last one is not a label of the series.
const LABELS: [&str; 4] = ["ADV", "SECOND", "THIRD", "BOGUS"];

/// Who signs a proposal, how far the signed attempt is off the right one, and
/// whose signature is broken.
#[derive(Clone, Copy, Debug)]
struct Signed(&'static [u32], i32, Option<u32>);

/// Attestors 0 to 2 are registered, and two of them are enough.
const GOOD: [Signed; 4] = [
    Signed(&[0, 1], 0, None),
    Signed(&[0, 2], 0, None),
    Signed(&[1, 2], 0, None),
    Signed(&[0, 1, 2], 0, None),
];
const BAD: [Signed; 10] = [
    Signed(&[], 0, None),
    Signed(&[2], 0, None),
    Signed(&[1, 1], 0, None),
    Signed(&[1, 0], 0, None),
    Signed(&[0, 3], 0, None),
    Signed(&[0, 1, 3], 0, None),
    Signed(&[0, 1], 1, None),
    Signed(&[0, 1], -1, None),
    Signed(&[0, 1], 0, Some(0)),
    Signed(&[0, 1, 2], 0, Some(2)),
];

/// None is the obvious label: the next in line for a proposal or a skip, the
/// newest record's for a challenge or a ruling.
type Label = Option<&'static str>;

#[derive(Debug)]
enum Op {
    /// When it's the label's turn, only the signatures can be wrong.
    Propose {
        label: Label,
        signed: Signed,
        attested_only: bool,
    },
    /// Well signed, but the rest is random.
    ProposeAnything {
        label: Label,
        attested_only: bool,
        doc: u8,
        released_back: u16,
        posted_after: u16,
    },
    Challenge {
        label: Label,
    },
    Rule {
        label: Label,
        keep: bool,
    },
    Skip {
        label: Label,
    },
    Advance {
        seconds: u64,
    },
}

/// One byte for most operations, and mostly the obvious label. libFuzzer takes
/// minutes to work up to long inputs, and even short ones should get as far as
/// a second attempt.
impl<'a> Arbitrary<'a> for Op {
    fn arbitrary(u: &mut Unstructured<'a>) -> arbitrary::Result<Self> {
        // libFuzzer likes runs of one byte. This makes them varied operations.
        let byte = (u.len() as u8).wrapping_mul(0x9d) ^ u.arbitrary::<u8>()?;
        let n = usize::from(byte / 16);
        let label = LABELS.get(n).copied();
        let attested_only = n % 8 >= 4;
        Ok(match byte % 16 {
            0..=3 => Op::Propose {
                label,
                signed: GOOD[n % GOOD.len()],
                attested_only,
            },
            4 | 5 => Op::Propose {
                label,
                signed: BAD[n % BAD.len()],
                attested_only,
            },
            6 => Op::ProposeAnything {
                label,
                attested_only,
                doc: u.arbitrary::<u8>()? % 8,
                released_back: u.arbitrary()?,
                posted_after: u.arbitrary()?,
            },
            7 | 8 => Op::Challenge { label },
            9 | 10 => Op::Rule {
                label,
                keep: n % 2 == 1,
            },
            11 => Op::Skip { label },
            // The end of a window that just opened, and a second before it.
            12 => Op::Advance { seconds: WINDOW },
            13 => Op::Advance {
                seconds: WINDOW - 1,
            },
            _ => Op::Advance {
                seconds: 1 + 600 * n as u64,
            },
        })
    }
}

struct World {
    env: Env,
    id: Address,
    client: OracleClient<'static>,
    token: Address,
    keys: std::vec::Vec<SigningKey>,
    series: Symbol,
    labels: Vec<Symbol>,
}

fn world() -> World {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_network_id(network_id(TESTNET));
    env.ledger().set_timestamp(T0);
    let admin = Address::generate(&env);
    let token = env
        .register_stellar_asset_contract_v2(admin.clone())
        .address();
    let keys: std::vec::Vec<SigningKey> = (0..4).map(test_key).collect();
    let registered = pubkeys(&env, &keys[..3]);
    let id = env.register(
        Oracle,
        (admin, registered, 2u32, WINDOW, token.clone(), BOND, GRACE),
    );
    let client = OracleClient::new(&env, &id);
    let series = Symbol::new(&env, "US_REAL_GDP_SAAR");
    let labels = Vec::from_iter(&env, LABELS[..3].iter().map(|l| Symbol::new(&env, l)));
    client.register_series(&series, &Symbol::new(&env, "pct"), &1, &labels);
    World {
        env,
        id,
        client,
        token,
        keys,
        series,
        labels,
    }
}

/// The records as stored, before any status is computed.
fn stored(w: &World) -> PeriodState {
    let key = DataKey::Period(w.series.clone(), PERIOD);
    let load = || w.env.storage().persistent().get(&key);
    let empty = PeriodState {
        vintages: Vec::new(&w.env),
        skipped: Vec::new(&w.env),
    };
    w.env.as_contract(&w.id, load).unwrap_or(empty)
}

/// The contract may refuse a call with one of its errors, but it never traps.
fn assert_no_trap<C: Debug>(r: Result<Result<(), C>, Result<Error, InvokeError>>, op: &Op) {
    let answered = matches!(r, Ok(Ok(())) | Err(Ok(_)));
    assert!(answered, "host error {r:?} on {op:?}");
}

fn propose(w: &World, op: &Op, state: &PeriodState, v: &VintageInput, signed: Signed) {
    let env = &w.env;
    let Signed(signers, attempts_off, broken) = signed;
    let voided = |r: &Vintage| r.status == Status::Voided && r.input.label == v.label;
    let attempt = state.vintages.iter().filter(voided).count() as u32;
    let claim = Claim {
        oracle: &w.id,
        series: &w.series,
        period: PERIOD,
        attempt: attempt.wrapping_add_signed(attempts_off),
        input: v,
    };
    let mut sigs = claim.sign(env, &w.keys, signers);
    if let Some(i) = broken {
        let mut s = sigs.get(i).unwrap();
        let mut bytes = s.sig.to_array();
        bytes[0] ^= 1;
        s.sig = BytesN::from_array(env, &bytes);
        sigs.set(i, s);
    }

    let verify = attempts_off == 0 && broken.is_none();
    let enough = matches!(signers, [0, 1] | [0, 2] | [1, 2] | [0, 1, 2]);
    let allowed = model::accepts(&w.labels, state, v, env.ledger().timestamp());
    let result = w.client.try_propose(&w.series, &PERIOD, v, &sigs);
    assert_eq!(
        result.is_ok(),
        verify && enough && allowed,
        "{result:?}, but signatures verify: {verify}, signers are enough: {enough}, \
         the rest is allowed: {allowed}, on {op:?}"
    );
    // `ed25519_verify` traps on a signature that doesn't verify.
    if verify {
        assert_no_trap(result, op);
    }
}

fn apply(w: &World, op: &Op) {
    let (env, client, series) = (&w.env, &w.client, &w.series);
    let now = env.ledger().timestamp();
    let state = stored(w);
    let taken = |l: &Symbol| {
        let live = |r: Vintage| r.status != Status::Voided && r.input.label == *l;
        state.skipped.contains(l) || state.vintages.iter().any(live)
    };
    let next = w.labels.iter().find(|l| !taken(l));
    let newest = state.vintages.last().map(|r| r.input.label);
    let pick = |label: Label, obvious: Option<Symbol>| {
        let named = label.map(|l| Symbol::new(env, l));
        named.or(obvious).unwrap_or(w.labels.get(0).unwrap())
    };

    match *op {
        Op::Propose {
            label,
            signed,
            attested_only,
        } => {
            let label = pick(label, next);
            // Later labels are released later.
            let place = w.labels.first_index_of(&label).unwrap_or(0);
            let released_at = now - WINDOW * u64::from(3 - place);
            let doc = state.vintages.len() as u8;
            // A small value and one far beyond an i64.
            let value = [34, -(1 << 100)][usize::from(doc % 2)];
            let tier = if attested_only { attested } else { gov };
            let v = VintageInput {
                label,
                ..tier(env, "", value, released_at, doc)
            };
            propose(w, op, &state, &v, signed);
        }
        Op::ProposeAnything {
            label,
            attested_only,
            doc,
            released_back,
            posted_after,
        } => {
            let released_at = now - u64::from(released_back);
            let tier = if attested_only { attested } else { gov };
            let mut v = tier(env, "", 0, released_at, doc);
            v.label = pick(label, next);
            v.anchor.posted_at = u64::from(posted_after);
            if !attested_only {
                v.anchor.posted_at += released_at;
            }
            propose(w, op, &state, &v, GOOD[0]);
        }
        Op::Challenge { label } => {
            let label = pick(label, newest);
            let c = Address::generate(env);
            StellarAssetClient::new(env, &w.token).mint(&c, &BOND);
            let reason = BytesN::from_array(env, &[9; 32]);
            let result = client.try_challenge(&c, series, &PERIOD, &label, &reason);
            assert_no_trap(result, op);
        }
        Op::Rule { label, keep } => {
            let label = pick(label, newest);
            assert_no_trap(
                client.try_resolve_dispute(series, &PERIOD, &label, &keep),
                op,
            );
        }
        Op::Skip { label } => {
            let label = pick(label, next);
            assert_no_trap(client.try_skip_label(series, &PERIOD, &label), op);
        }
        Op::Advance { seconds } => env.ledger().set_timestamp(now + seconds),
    }
}

/// `FirstPrint`, every `Label`, and `AsOf` on both sides of every release and
/// of the end of the grace period, and at the end of time.
fn policies(w: &World, state: &PeriodState, now: u64) -> std::vec::Vec<Policy> {
    let releases = state.vintages.iter().map(|v| v.input.released_at);
    let mut times: std::vec::Vec<u64> = releases.flat_map(|r| [r - 1, r]).collect();
    times.extend([now - GRACE, now - GRACE + 1, u64::MAX]);
    std::iter::once(Policy::FirstPrint)
        .chain(w.labels.iter().map(Policy::Label))
        .chain(times.into_iter().map(Policy::AsOf))
        .collect()
}

fn check(w: &World, before: &PeriodState, state: &PeriodState) {
    let (now, stored) = (w.env.ledger().timestamp(), stored(w));
    assert_eq!(state, &model::shown(&stored, now), "period");
    model::check_history(before, state);
    model::check_attempts(state);

    for policy in policies(w, &stored, now) {
        let got = w.client.resolve(&w.series, &PERIOD, &policy);
        let want = model::resolve(&w.labels, &stored, &policy, now, GRACE);
        assert_eq!(got, want, "{policy:?}");
    }

    let disputed = |v: &Vintage| v.status == Status::Disputed;
    let disputes = state.vintages.iter().filter(disputed).count() as i128;
    let bonds = TokenClient::new(&w.env, &w.token).balance(&w.id);
    assert_eq!(bonds, disputes * BOND, "one bond per open dispute");
}

fuzz_target!(|ops: std::vec::Vec<Op>| {
    let w = world();
    let mut before = w.client.period(&w.series, &PERIOD);
    for op in ops.iter().take(32) {
        apply(&w, op);
        let state = w.client.period(&w.series, &PERIOD);
        check(&w, &before, &state);
        before = state;
    }
});
