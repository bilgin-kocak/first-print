//! Oracle unit tests: one test per error (SPEC §5.1, PLAN §3), the policy
//! table, events, TTLs and authorization trees.
extern crate std;

use super::*;
use ed25519_dalek::{Signer, SigningKey};
use fp_types::{claim_message, voided_count, Anchor};
use sha2::{Digest, Sha256};
use soroban_sdk::{
    symbol_short,
    testutils::{
        storage::{Instance as _, Persistent as _},
        Address as _, AuthorizedFunction, AuthorizedInvocation, Events as _, Ledger as _,
    },
    token::{StellarAssetClient, TokenClient},
    vec, Event, IntoVal,
};

pub const TESTNET: &str = "Test SDF Network ; September 2015";
/// 2026-12-11T14:40:00Z
pub const T0: u64 = 1_797_000_000;
pub const WINDOW: u64 = 3_600;
pub const GRACE: u64 = 7_200;
pub const BOND: i128 = 5_000_000;
pub const Q3: u32 = 20263;
pub const R_ADV: u64 = T0 - 90_000;
pub const R_SECOND: u64 = T0 - 60_000;
pub const R_THIRD: u64 = T0 - 30_000;

/// Deterministic, public, test-only attestor key i: seed = sha256("first-print test attestor {i}").
pub fn test_key(i: u32) -> SigningKey {
    let seed: [u8; 32] =
        Sha256::digest(std::format!("first-print test attestor {i}").as_bytes()).into();
    SigningKey::from_bytes(&seed)
}

pub fn network_id(passphrase: &str) -> [u8; 32] {
    Sha256::digest(passphrase.as_bytes()).into()
}

pub fn gdp(env: &Env) -> Symbol {
    Symbol::new(env, "US_REAL_GDP_SAAR")
}

fn sym(env: &Env, s: &str) -> Symbol {
    Symbol::new(env, s)
}

pub fn extractor(env: &Env) -> BytesN<32> {
    env.crypto()
        .sha256(&Bytes::from_slice(env, b"bea-gdp-headline/1"))
        .into()
}

pub fn pubkeys(env: &Env, keys: &[SigningKey]) -> Vec<BytesN<32>> {
    let mut out = Vec::new(env);
    for k in keys {
        out.push_back(BytesN::from_array(env, &k.verifying_key().to_bytes()));
    }
    out
}

/// A government-anchored input; `doc` makes the document and anchor hashes unique.
pub fn gov(env: &Env, label: &str, value: i128, released_at: u64, doc: u8) -> VintageInput {
    VintageInput {
        label: sym(env, label),
        value,
        released_at,
        doc_sha256: BytesN::from_array(env, &[doc; 32]),
        anchor: Anchor {
            tier: Tier::GovAnchored,
            tx_hash: BytesN::from_array(env, &[doc ^ 0xff; 32]),
            ledger: 65_000_000,
            posted_at: released_at + 3_000,
        },
        extractor: extractor(env),
    }
}

fn attested(env: &Env, label: &str, value: i128, released_at: u64, doc: u8) -> VintageInput {
    let mut v = gov(env, label, value, released_at, doc);
    v.anchor = Anchor {
        tier: Tier::AttestedOnly,
        tx_hash: BytesN::from_array(env, &[0; 32]),
        ledger: 0,
        posted_at: 0,
    };
    v
}

pub struct Setup<'a> {
    pub env: Env,
    pub id: Address,
    pub client: OracleClient<'a>,
    pub admin: Address,
    pub keys: std::vec::Vec<SigningKey>,
    pub token: Address,
}

pub fn setup_with<'a>(nkeys: u32, threshold: u32, bond: i128) -> Setup<'a> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_network_id(network_id(TESTNET));
    env.ledger().set_timestamp(T0);
    env.ledger().set_sequence_number(1_000);
    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let keys: std::vec::Vec<SigningKey> = (0..nkeys).map(test_key).collect();
    let id = env.register(
        Oracle,
        (
            admin.clone(),
            pubkeys(&env, &keys),
            threshold,
            WINDOW,
            sac.address(),
            bond,
            GRACE,
        ),
    );
    let client = OracleClient::new(&env, &id);
    client.register_series(
        &gdp(&env),
        &symbol_short!("pct"),
        &1,
        &vec![
            &env,
            symbol_short!("ADV"),
            symbol_short!("SECOND"),
            symbol_short!("THIRD"),
        ],
    );
    Setup {
        env,
        id,
        client,
        admin,
        keys,
        token: sac.address(),
    }
}

pub fn setup<'a>() -> Setup<'a> {
    setup_with(3, 2, BOND)
}

impl Setup<'_> {
    /// Signs the canonical claim for `v` with the given attestor indices.
    pub fn sign_attempt(
        &self,
        series: &Symbol,
        period: u32,
        attempt: u32,
        v: &VintageInput,
        idx: &[u32],
    ) -> Vec<AttestorSig> {
        let env = &self.env;
        let claim = canonical_claim(
            env,
            &env.ledger().network_id(),
            &self.id,
            series,
            period,
            attempt,
            v,
        );
        let msg = claim_message(env, &claim).to_array();
        let mut out = Vec::new(env);
        for &i in idx {
            let sig = self.keys[i as usize].sign(&msg).to_bytes();
            out.push_back(AttestorSig {
                index: i,
                sig: BytesN::from_array(env, &sig),
            });
        }
        out
    }

    /// Signs with the attempt the contract will expect now.
    pub fn sign(&self, period: u32, v: &VintageInput, idx: &[u32]) -> Vec<AttestorSig> {
        let state = self.client.period(&gdp(&self.env), &period);
        let attempt = voided_count(&state, &v.label);
        self.sign_attempt(&gdp(&self.env), period, attempt, v, idx)
    }

    pub fn propose(&self, period: u32, v: &VintageInput) {
        let sigs = self.sign(period, v, &[0, 1]);
        self.client.propose(&gdp(&self.env), &period, v, &sigs);
    }

    pub fn try_propose(&self, v: &VintageInput) -> Result<(), Error> {
        let sigs = self.sign(Q3, v, &[0, 1]);
        match self.client.try_propose(&gdp(&self.env), &Q3, v, &sigs) {
            Ok(Ok(())) => Ok(()),
            Err(Ok(e)) => Err(e),
            other => panic!("expected a contract result, got {other:?}"),
        }
    }

    pub fn adv(&self) -> VintageInput {
        gov(&self.env, "ADV", 34, R_ADV, 1)
    }

    pub fn second(&self) -> VintageInput {
        gov(&self.env, "SECOND", 43, R_SECOND, 2)
    }

    pub fn third(&self) -> VintageInput {
        gov(&self.env, "THIRD", 44, R_THIRD, 3)
    }

    pub fn funded_challenger(&self) -> Address {
        let c = Address::generate(&self.env);
        StellarAssetClient::new(&self.env, &self.token).mint(&c, &(BOND * 10));
        c
    }

    pub fn challenge(&self, label: &str) -> Address {
        let c = self.funded_challenger();
        self.client.challenge(
            &c,
            &gdp(&self.env),
            &Q3,
            &sym(&self.env, label),
            &BytesN::from_array(&self.env, &[7; 32]),
        );
        c
    }

    /// Proposes, challenges and voids `v`.
    pub fn propose_and_void(&self, v: &VintageInput) {
        self.propose(Q3, v);
        let c = self.funded_challenger();
        self.client.challenge(
            &c,
            &gdp(&self.env),
            &Q3,
            &v.label,
            &BytesN::from_array(&self.env, &[7; 32]),
        );
        self.client
            .resolve_dispute(&gdp(&self.env), &Q3, &v.label, &false);
    }

    pub fn resolve(&self, policy: Policy) -> Resolution {
        self.client.resolve(&gdp(&self.env), &Q3, &policy)
    }

    pub fn status(&self, label: &str) -> Status {
        let state = self.client.period(&gdp(&self.env), &Q3);
        fp_types::live_vintage(&state, &sym(&self.env, label))
            .map(|(_, v)| v.status)
            .unwrap_or(Status::Voided)
    }

    pub fn set_time(&self, t: u64) {
        self.env.ledger().set_timestamp(t);
    }

    pub fn balance(&self, a: &Address) -> i128 {
        TokenClient::new(&self.env, &self.token).balance(a)
    }
}

fn label(env: &Env, s: &str) -> Policy {
    Policy::Label(sym(env, s))
}

fn ready(env: &Env, value: i128, l: &str, released_at: u64) -> Resolution {
    Resolution::Ready(value, sym(env, l), released_at)
}

/// The call failed for a reason other than a contract error (trap or auth).
fn assert_host_failure<T: std::fmt::Debug, E: std::fmt::Debug, C: std::fmt::Debug>(
    r: Result<Result<T, C>, Result<E, soroban_sdk::InvokeError>>,
) {
    assert!(
        matches!(r, Err(Err(_))),
        "expected a host failure, got {r:?}"
    );
}

// ---------------------------------------------------------------------------
// Constructor and configuration
// ---------------------------------------------------------------------------

#[test]
fn constructor_stores_config_and_attestors() {
    let s = setup();
    let cfg = s.client.config();
    assert_eq!(cfg.admin, s.admin);
    assert_eq!(cfg.challenge_window, WINDOW);
    assert_eq!(cfg.bond_token, s.token);
    assert_eq!(cfg.bond_amount, BOND);
    assert_eq!(cfg.as_of_grace, GRACE);
    let set = s.client.attestors();
    assert_eq!(set.threshold, 2);
    assert_eq!(set.keys, pubkeys(&s.env, &s.keys));
}

fn register_raw(keys: &[SigningKey], threshold: u32, window: u64, bond: i128) -> Env {
    let env = Env::default();
    let admin = Address::generate(&env);
    let token = Address::generate(&env);
    let pk = pubkeys(&env, keys);
    env.register(Oracle, (admin, pk, threshold, window, token, bond, GRACE));
    env
}

fn keys(n: u32) -> std::vec::Vec<SigningKey> {
    (0..n).map(test_key).collect()
}

#[test]
fn constructor_accepts_edge_configs() {
    register_raw(&keys(1), 1, 1, 0);
    register_raw(&keys(16), 16, 1, 0);
}

#[test]
#[should_panic(expected = "Error(Contract, #15)")]
fn constructor_rejects_zero_threshold() {
    register_raw(&keys(3), 0, WINDOW, BOND);
}

#[test]
#[should_panic(expected = "Error(Contract, #15)")]
fn constructor_rejects_threshold_above_key_count() {
    register_raw(&keys(3), 4, WINDOW, BOND);
}

#[test]
#[should_panic(expected = "Error(Contract, #15)")]
fn constructor_rejects_duplicate_keys() {
    register_raw(&[test_key(0), test_key(1), test_key(0)], 2, WINDOW, BOND);
}

#[test]
#[should_panic(expected = "Error(Contract, #15)")]
fn constructor_rejects_more_than_16_keys() {
    register_raw(&keys(17), 2, WINDOW, BOND);
}

#[test]
#[should_panic(expected = "Error(Contract, #15)")]
fn constructor_rejects_zero_window() {
    register_raw(&keys(3), 2, 0, BOND);
}

#[test]
#[should_panic(expected = "Error(Contract, #15)")]
fn constructor_rejects_negative_bond() {
    register_raw(&keys(3), 2, WINDOW, -1);
}

// ---------------------------------------------------------------------------
// register_series
// ---------------------------------------------------------------------------

#[test]
fn register_series_stores_config_emits_and_records_admin_auth() {
    let s = setup();
    let env = &s.env;
    let id = sym(env, "US_PAYEMS_CHG");
    let labels = vec![
        env,
        symbol_short!("FIRST"),
        symbol_short!("REV1"),
        symbol_short!("REV2"),
        symbol_short!("BENCH"),
    ];
    s.client
        .register_series(&id, &symbol_short!("thousands"), &0, &labels);
    let ev = SeriesRegistered {
        series: id.clone(),
        unit: symbol_short!("thousands"),
        scale: 0,
        labels: labels.clone(),
    };
    assert_eq!(env.events().all(), std::vec![ev.to_xdr(env, &s.id)]);
    assert_eq!(
        env.auths(),
        std::vec![(
            s.admin.clone(),
            AuthorizedInvocation {
                function: AuthorizedFunction::Contract((
                    s.id.clone(),
                    sym(env, "register_series"),
                    (id.clone(), symbol_short!("thousands"), 0u32, labels.clone()).into_val(env),
                )),
                sub_invocations: std::vec![],
            }
        )]
    );
    let cfg = s.client.series(&id);
    assert_eq!(cfg.scale, 0);
    assert_eq!(cfg.labels, labels);
}

#[test]
fn register_series_is_immutable() {
    let s = setup();
    let env = &s.env;
    let r = s.client.try_register_series(
        &gdp(env),
        &symbol_short!("pct"),
        &2,
        &vec![env, symbol_short!("ADV")],
    );
    assert_eq!(r, Err(Ok(Error::SeriesExists)));
}

#[test]
fn register_series_rejects_invalid_shapes() {
    let s = setup();
    let env = &s.env;
    let unit = symbol_short!("u");
    let nine = vec![
        env,
        symbol_short!("L1"),
        symbol_short!("L2"),
        symbol_short!("L3"),
        symbol_short!("L4"),
        symbol_short!("L5"),
        symbol_short!("L6"),
        symbol_short!("L7"),
        symbol_short!("L8"),
        symbol_short!("L9"),
    ];
    let cases = [
        (0u32, Vec::new(env)),
        (0, nine.clone()),
        (
            0,
            vec![
                env,
                symbol_short!("A"),
                symbol_short!("B"),
                symbol_short!("A"),
            ],
        ),
        (19, vec![env, symbol_short!("A")]),
    ];
    for (i, (scale, labels)) in cases.iter().enumerate() {
        let id = sym(env, &std::format!("BAD{i}"));
        assert_eq!(
            s.client.try_register_series(&id, &unit, scale, labels),
            Err(Ok(Error::InvalidSeries)),
            "case {i}"
        );
    }
    let mut eight = nine.clone();
    eight.pop_back();
    s.client
        .register_series(&symbol_short!("OK8"), &unit, &18, &eight);
}

#[test]
fn admin_functions_require_the_admin() {
    let s = setup();
    let env = &s.env;
    s.propose(Q3, &s.adv());
    s.challenge("ADV");
    env.set_auths(&[]);
    assert_host_failure(s.client.try_register_series(
        &symbol_short!("X"),
        &symbol_short!("u"),
        &0,
        &vec![env, symbol_short!("A")],
    ));
    assert_host_failure(
        s.client
            .try_skip_label(&gdp(env), &20262, &symbol_short!("ADV")),
    );
    assert_host_failure(
        s.client
            .try_resolve_dispute(&gdp(env), &Q3, &symbol_short!("ADV"), &true),
    );
    assert_host_failure(s.client.try_set_attestors(&pubkeys(env, &keys(1)), &1));
    assert_eq!(s.status("ADV"), Status::Disputed);
    assert_eq!(s.client.attestors().threshold, 2);
}

// ---------------------------------------------------------------------------
// propose: happy path, events, TTL, no auth needed
// ---------------------------------------------------------------------------

#[test]
fn propose_stores_a_proposed_vintage_and_emits() {
    let s = setup();
    let env = &s.env;
    let v = s.adv();
    s.propose(Q3, &v);
    let ev = Proposed {
        series: gdp(env),
        period: Q3,
        label: symbol_short!("ADV"),
        attempt: 0,
        value: 34,
        released_at: R_ADV,
        doc_sha256: v.doc_sha256.clone(),
        tier: Tier::GovAnchored,
        anchor_tx: v.anchor.tx_hash.clone(),
        finalizes_at: T0 + WINDOW,
    };
    assert_eq!(env.events().all(), std::vec![ev.to_xdr(env, &s.id)]);
    // Anyone may submit: no authorization was required.
    assert_eq!(env.auths(), std::vec![]);
    let vs = s.client.vintages(&gdp(env), &Q3);
    assert_eq!(vs.len(), 1);
    let got = vs.get(0).unwrap();
    assert_eq!(got.input, v);
    assert_eq!(got.attempt, 0);
    assert_eq!(got.proposed_at, T0);
    assert_eq!(got.finalizes_at, T0 + WINDOW);
    assert_eq!(got.status, Status::Proposed);
    assert_eq!(got.challenger, None);
}

#[test]
fn status_becomes_final_when_the_window_passes() {
    let s = setup();
    s.propose(Q3, &s.adv());
    s.set_time(T0 + WINDOW - 1);
    assert_eq!(s.status("ADV"), Status::Proposed);
    s.set_time(T0 + WINDOW);
    assert_eq!(s.status("ADV"), Status::Final);
}

#[test]
fn propose_extends_entry_and_instance_ttl() {
    let s = setup();
    s.propose(Q3, &s.adv());
    let (period_ttl, series_ttl, instance_ttl) = s.env.as_contract(&s.id, || {
        let p = s.env.storage().persistent();
        (
            p.get_ttl(&DataKey::Period(gdp(&s.env), Q3)),
            p.get_ttl(&DataKey::Series(gdp(&s.env))),
            s.env.storage().instance().get_ttl(),
        )
    });
    assert_eq!(period_ttl, TTL_EXTEND_TO);
    assert_eq!(series_ttl, TTL_EXTEND_TO);
    assert_eq!(instance_ttl, TTL_EXTEND_TO);
}

#[test]
fn all_three_labels_in_order() {
    let s = setup();
    s.propose(Q3, &s.adv());
    s.propose(Q3, &s.second());
    s.propose(Q3, &s.third());
    assert_eq!(s.client.vintages(&gdp(&s.env), &Q3).len(), 3);
}

#[test]
fn periods_are_independent() {
    let s = setup();
    s.propose(Q3, &s.adv());
    // Q2 has no ADV yet, so its SECOND is out of order even though Q3 has one.
    let v = gov(&s.env, "SECOND", 15, R_SECOND, 9);
    let sigs = s.sign(20262, &v, &[0, 1]);
    assert_eq!(
        s.client.try_propose(&gdp(&s.env), &20262, &v, &sigs),
        Err(Ok(Error::LabelOutOfOrder))
    );
}

#[test]
fn attested_only_vintage_with_zero_anchor_is_accepted() {
    let s = setup();
    s.propose(Q3, &attested(&s.env, "ADV", -3, R_ADV, 1));
    assert_eq!(s.status("ADV"), Status::Proposed);
}

// ---------------------------------------------------------------------------
// propose: one test per error, in check order
// ---------------------------------------------------------------------------

#[test]
fn propose_series_unknown() {
    let s = setup();
    let v = s.adv();
    let series = symbol_short!("NOPE");
    let sigs = s.sign_attempt(&series, Q3, 0, &v, &[0, 1]);
    assert_eq!(
        s.client.try_propose(&series, &Q3, &v, &sigs),
        Err(Ok(Error::SeriesUnknown))
    );
    assert_eq!(s.client.try_series(&series), Err(Ok(Error::SeriesUnknown)));
}

#[test]
fn propose_label_not_allowed() {
    let s = setup();
    let v = gov(&s.env, "FOURTH", 1, R_ADV, 1);
    assert_eq!(s.try_propose(&v), Err(Error::LabelNotAllowed));
}

#[test]
fn propose_label_out_of_order() {
    let s = setup();
    assert_eq!(s.try_propose(&s.second()), Err(Error::LabelOutOfOrder));
    s.propose(Q3, &s.adv());
    assert_eq!(s.try_propose(&s.third()), Err(Error::LabelOutOfOrder));
}

#[test]
fn propose_label_exists() {
    let s = setup();
    s.propose(Q3, &s.adv());
    let again = gov(&s.env, "ADV", 35, R_ADV, 8);
    assert_eq!(s.try_propose(&again), Err(Error::LabelExists));
}

#[test]
fn propose_label_skipped() {
    let s = setup();
    s.client
        .skip_label(&gdp(&s.env), &Q3, &symbol_short!("ADV"));
    assert_eq!(s.try_propose(&s.adv()), Err(Error::LabelSkipped));
    // ...and the next label may proceed past the skip.
    s.propose(Q3, &s.second());
}

#[test]
fn propose_release_in_future() {
    let s = setup();
    let v = gov(&s.env, "ADV", 34, T0 + 1, 1);
    assert_eq!(s.try_propose(&v), Err(Error::ReleaseInFuture));
}

#[test]
fn propose_release_not_monotonic_against_earlier_label() {
    let s = setup();
    s.propose(Q3, &s.adv());
    let same = gov(&s.env, "SECOND", 43, R_ADV, 2);
    assert_eq!(s.try_propose(&same), Err(Error::ReleaseNotMonotonic));
    let before = gov(&s.env, "SECOND", 43, R_ADV - 1, 2);
    assert_eq!(s.try_propose(&before), Err(Error::ReleaseNotMonotonic));
}

#[test]
fn propose_release_not_monotonic_against_later_label() {
    let s = setup();
    s.propose(Q3, &s.adv());
    s.propose(Q3, &s.second());
    s.challenge("ADV");
    s.client
        .resolve_dispute(&gdp(&s.env), &Q3, &symbol_short!("ADV"), &false);
    let after_second = gov(&s.env, "ADV", 34, R_SECOND, 5);
    assert_eq!(
        s.try_propose(&after_second),
        Err(Error::ReleaseNotMonotonic)
    );
    let ok = gov(&s.env, "ADV", 34, R_SECOND - 1, 5);
    s.propose(Q3, &ok);
    assert_eq!(
        s.client.vintages(&gdp(&s.env), &Q3).get(2).unwrap().attempt,
        1
    );
}

#[test]
fn propose_anchor_before_release() {
    let s = setup();
    let mut v = s.adv();
    v.anchor.posted_at = v.released_at - 1;
    assert_eq!(s.try_propose(&v), Err(Error::AnchorBeforeRelease));
    v.anchor.posted_at = v.released_at;
    s.propose(Q3, &v);
}

#[test]
fn propose_invalid_anchor() {
    let s = setup();
    let env = &s.env;
    let mut zero_tx = s.adv();
    zero_tx.anchor.tx_hash = BytesN::from_array(env, &[0; 32]);
    let mut zero_ledger = s.adv();
    zero_ledger.anchor.ledger = 0;
    let mut future_post = s.adv();
    future_post.anchor.posted_at = T0 + 1;
    let mut attested_with_tx = attested(env, "ADV", 34, R_ADV, 1);
    attested_with_tx.anchor.tx_hash = BytesN::from_array(env, &[1; 32]);
    let mut attested_with_time = attested(env, "ADV", 34, R_ADV, 1);
    attested_with_time.anchor.posted_at = R_ADV;
    for v in [
        zero_tx,
        zero_ledger,
        future_post,
        attested_with_tx,
        attested_with_time,
    ] {
        assert_eq!(s.try_propose(&v), Err(Error::InvalidAnchor));
    }
}

#[test]
fn propose_duplicate_doc_hash() {
    let s = setup();
    s.propose(Q3, &s.adv());
    let mut v = s.second();
    v.doc_sha256 = s.adv().doc_sha256;
    assert_eq!(s.try_propose(&v), Err(Error::DuplicateDocHash));
}

#[test]
fn voided_doc_hash_may_be_reused() {
    let s = setup();
    s.propose_and_void(&s.adv());
    s.propose(Q3, &s.adv());
    assert_eq!(s.status("ADV"), Status::Proposed);
}

#[test]
fn propose_threshold_not_met() {
    let s = setup();
    let env = &s.env;
    let v = s.adv();
    let one = s.sign(Q3, &v, &[2]);
    assert_eq!(
        s.client.try_propose(&gdp(env), &Q3, &v, &one),
        Err(Ok(Error::ThresholdNotMet))
    );
    assert_eq!(
        s.client.try_propose(&gdp(env), &Q3, &v, &Vec::new(env)),
        Err(Ok(Error::ThresholdNotMet))
    );
}

#[test]
fn propose_duplicate_signer() {
    let s = setup();
    let env = &s.env;
    let v = s.adv();
    let twice = s.sign(Q3, &v, &[1, 1]);
    assert_eq!(
        s.client.try_propose(&gdp(env), &Q3, &v, &twice),
        Err(Ok(Error::DuplicateSigner))
    );
    let descending = s.sign(Q3, &v, &[2, 0]);
    assert_eq!(
        s.client.try_propose(&gdp(env), &Q3, &v, &descending),
        Err(Ok(Error::DuplicateSigner))
    );
}

#[test]
fn propose_unknown_attestor() {
    let s = setup();
    let env = &s.env;
    let v = s.adv();
    let mut sigs = s.sign(Q3, &v, &[0, 1]);
    let mut extra = sigs.get(1).unwrap();
    extra.index = 3;
    sigs.push_back(extra);
    assert_eq!(
        s.client.try_propose(&gdp(env), &Q3, &v, &sigs),
        Err(Ok(Error::UnknownAttestor))
    );
}

#[test]
fn propose_bad_signature_traps() {
    let s = setup();
    let env = &s.env;
    let v = s.adv();
    let mut sigs = s.sign(Q3, &v, &[0, 1]);
    let mut bad = sigs.get(1).unwrap();
    let mut bytes = bad.sig.to_array();
    bytes[0] ^= 1;
    bad.sig = BytesN::from_array(env, &bytes);
    sigs.set(1, bad);
    assert_host_failure(s.client.try_propose(&gdp(env), &Q3, &v, &sigs));
    assert_eq!(s.client.vintages(&gdp(env), &Q3).len(), 0);
}

#[test]
fn signature_is_bound_to_every_signed_field() {
    let s = setup();
    let env = &s.env;
    let v = s.adv();
    let sigs = s.sign(Q3, &v, &[0, 1]);
    let mut value = v.clone();
    value.value = 35;
    let mut doc = v.clone();
    doc.doc_sha256 = BytesN::from_array(env, &[9; 32]);
    let mut posted = v.clone();
    posted.anchor.posted_at += 1;
    let mut ext = v.clone();
    ext.extractor = BytesN::from_array(env, &[9; 32]);
    for tampered in [value, doc, posted, ext] {
        assert_host_failure(s.client.try_propose(&gdp(env), &Q3, &tampered, &sigs));
    }
    // Same input, different period.
    s.propose(Q3, &v);
    assert_host_failure(s.client.try_propose(&gdp(env), &20262, &v, &sigs));
}

#[test]
fn signature_is_bound_to_network_and_oracle() {
    let s = setup();
    let env = &s.env;
    let v = s.adv();
    // Signed for the public network.
    env.ledger()
        .set_network_id(network_id("Public Global Stellar Network ; September 2015"));
    let mainnet = s.sign(Q3, &v, &[0, 1]);
    env.ledger().set_network_id(network_id(TESTNET));
    assert_host_failure(s.client.try_propose(&gdp(env), &Q3, &v, &mainnet));
    // Signed for another oracle contract.
    let other = Address::generate(env);
    let claim = canonical_claim(
        env,
        &env.ledger().network_id(),
        &other,
        &gdp(env),
        Q3,
        0,
        &v,
    );
    let msg = claim_message(env, &claim).to_array();
    let mut sigs = Vec::new(env);
    for i in 0..2u32 {
        sigs.push_back(AttestorSig {
            index: i,
            sig: BytesN::from_array(env, &s.keys[i as usize].sign(&msg).to_bytes()),
        });
    }
    assert_host_failure(s.client.try_propose(&gdp(env), &Q3, &v, &sigs));
}

#[test]
fn replayed_signatures_fail_after_a_void() {
    let s = setup();
    let env = &s.env;
    let v = s.adv();
    let first = s.sign(Q3, &v, &[0, 1]);
    s.client.propose(&gdp(env), &Q3, &v, &first);
    s.challenge("ADV");
    s.client
        .resolve_dispute(&gdp(env), &Q3, &symbol_short!("ADV"), &false);
    // The claim now carries attempt 1, so the attempt-0 signatures fail.
    assert_host_failure(s.client.try_propose(&gdp(env), &Q3, &v, &first));
    s.propose(Q3, &v);
    let vs = s.client.vintages(&gdp(env), &Q3);
    assert_eq!(vs.get(1).unwrap().attempt, 1);
}

#[test]
fn propose_too_many_attempts() {
    let s = setup();
    for _ in 0..=MAX_REPROPOSALS {
        s.propose_and_void(&s.adv());
    }
    assert_eq!(s.try_propose(&s.adv()), Err(Error::TooManyAttempts));
    assert_eq!(
        s.client.vintages(&gdp(&s.env), &Q3).len(),
        MAX_REPROPOSALS + 1
    );
}

// ---------------------------------------------------------------------------
// skip_label
// ---------------------------------------------------------------------------

#[test]
fn skip_label_emits_and_records() {
    let s = setup();
    let env = &s.env;
    s.client.skip_label(&gdp(env), &Q3, &symbol_short!("ADV"));
    let ev = Skipped {
        series: gdp(env),
        period: Q3,
        label: symbol_short!("ADV"),
    };
    assert_eq!(env.events().all(), std::vec![ev.to_xdr(env, &s.id)]);
    let state = s.client.period(&gdp(env), &Q3);
    assert_eq!(state.skipped, vec![env, symbol_short!("ADV")]);
}

#[test]
fn skip_label_errors() {
    let s = setup();
    let env = &s.env;
    assert_eq!(
        s.client
            .try_skip_label(&symbol_short!("NOPE"), &Q3, &symbol_short!("ADV")),
        Err(Ok(Error::SeriesUnknown))
    );
    assert_eq!(
        s.client
            .try_skip_label(&gdp(env), &Q3, &symbol_short!("FOURTH")),
        Err(Ok(Error::LabelNotAllowed))
    );
    s.propose(Q3, &s.adv());
    assert_eq!(
        s.client
            .try_skip_label(&gdp(env), &Q3, &symbol_short!("ADV")),
        Err(Ok(Error::LabelExists))
    );
    s.client.skip_label(&gdp(env), &Q3, &symbol_short!("THIRD"));
    assert_eq!(
        s.client
            .try_skip_label(&gdp(env), &Q3, &symbol_short!("THIRD")),
        Err(Ok(Error::LabelSkipped))
    );
}

#[test]
fn a_label_with_only_voided_records_may_be_skipped() {
    let s = setup();
    s.propose_and_void(&s.adv());
    s.client
        .skip_label(&gdp(&s.env), &Q3, &symbol_short!("ADV"));
    s.propose(Q3, &s.second());
}

// ---------------------------------------------------------------------------
// challenge
// ---------------------------------------------------------------------------

#[test]
fn challenge_escrows_bond_emits_and_records_auth() {
    let s = setup();
    let env = &s.env;
    s.propose(Q3, &s.adv());
    let c = s.funded_challenger();
    let reason = BytesN::from_array(env, &[7; 32]);
    s.client
        .challenge(&c, &gdp(env), &Q3, &symbol_short!("ADV"), &reason);
    let ev = Challenged {
        series: gdp(env),
        period: Q3,
        label: symbol_short!("ADV"),
        challenger: c.clone(),
        reason: reason.clone(),
        bond: BOND,
    };
    assert_eq!(
        env.events().all().filter_by_contract(&s.id),
        std::vec![ev.to_xdr(env, &s.id)]
    );
    assert_eq!(
        env.auths(),
        std::vec![(
            c.clone(),
            AuthorizedInvocation {
                function: AuthorizedFunction::Contract((
                    s.id.clone(),
                    symbol_short!("challenge"),
                    (
                        c.clone(),
                        gdp(env),
                        Q3,
                        symbol_short!("ADV"),
                        reason.clone()
                    )
                        .into_val(env),
                )),
                sub_invocations: std::vec![AuthorizedInvocation {
                    function: AuthorizedFunction::Contract((
                        s.token.clone(),
                        symbol_short!("transfer"),
                        (c.clone(), s.id.clone(), BOND).into_val(env),
                    )),
                    sub_invocations: std::vec![],
                }],
            }
        )]
    );
    assert_eq!(s.balance(&c), BOND * 9);
    assert_eq!(s.balance(&s.id), BOND);
    let v = s.client.vintages(&gdp(env), &Q3).get(0).unwrap();
    assert_eq!(v.status, Status::Disputed);
    assert_eq!(v.challenger, Some(c));
    // Disputed stays disputed after the window: it never finalizes by time.
    s.set_time(T0 + WINDOW * 10);
    assert_eq!(s.status("ADV"), Status::Disputed);
}

#[test]
fn challenge_requires_the_challengers_auth() {
    let s = setup();
    let env = &s.env;
    s.propose(Q3, &s.adv());
    let c = s.funded_challenger();
    env.set_auths(&[]);
    assert_host_failure(s.client.try_challenge(
        &c,
        &gdp(env),
        &Q3,
        &symbol_short!("ADV"),
        &BytesN::from_array(env, &[7; 32]),
    ));
}

#[test]
fn challenge_errors() {
    let s = setup();
    let env = &s.env;
    let c = s.funded_challenger();
    let reason = BytesN::from_array(env, &[7; 32]);
    let adv = symbol_short!("ADV");
    let attempt = |label: &Symbol| s.client.try_challenge(&c, &gdp(env), &Q3, label, &reason);

    assert_eq!(attempt(&adv), Err(Ok(Error::VintageNotFound)));
    assert_eq!(
        s.client
            .try_challenge(&c, &symbol_short!("NOPE"), &Q3, &adv, &reason),
        Err(Ok(Error::SeriesUnknown))
    );

    s.propose(Q3, &s.adv());
    s.set_time(T0 + WINDOW);
    assert_eq!(attempt(&adv), Err(Ok(Error::ChallengeWindowClosed)));

    s.set_time(T0 + WINDOW + 10);
    s.propose(Q3, &s.second());
    s.challenge("SECOND");
    assert_eq!(
        attempt(&symbol_short!("SECOND")),
        Err(Ok(Error::AlreadyDisputed))
    );
    s.client
        .resolve_dispute(&gdp(env), &Q3, &symbol_short!("SECOND"), &true);
    assert_eq!(
        attempt(&symbol_short!("SECOND")),
        Err(Ok(Error::AlreadyFinal))
    );
}

#[test]
fn challenge_without_bond_moves_no_tokens() {
    let s = setup_with(3, 2, 0);
    let env = &s.env;
    s.propose(Q3, &s.adv());
    let c = Address::generate(env);
    s.client.challenge(
        &c,
        &gdp(env),
        &Q3,
        &symbol_short!("ADV"),
        &BytesN::from_array(env, &[7; 32]),
    );
    assert_eq!(env.events().all().events().len(), 1);
    s.client
        .resolve_dispute(&gdp(env), &Q3, &symbol_short!("ADV"), &false);
    assert_eq!(s.balance(&c), 0);
}

// ---------------------------------------------------------------------------
// resolve_dispute
// ---------------------------------------------------------------------------

#[test]
fn resolve_dispute_keep_pays_admin_and_finalizes() {
    let s = setup();
    let env = &s.env;
    s.propose(Q3, &s.adv());
    let c = s.challenge("ADV");
    s.client
        .resolve_dispute(&gdp(env), &Q3, &symbol_short!("ADV"), &true);
    let ev = DisputeResolved {
        series: gdp(env),
        period: Q3,
        label: symbol_short!("ADV"),
        keep: true,
        bond_to: s.admin.clone(),
    };
    assert_eq!(
        env.events().all().filter_by_contract(&s.id),
        std::vec![ev.to_xdr(env, &s.id)]
    );
    assert_eq!(s.balance(&s.admin), BOND);
    assert_eq!(s.balance(&c), BOND * 9);
    assert_eq!(s.balance(&s.id), 0);
    // Final immediately, even inside the original window.
    assert_eq!(s.status("ADV"), Status::Final);
    assert_eq!(s.resolve(Policy::FirstPrint), ready(env, 34, "ADV", R_ADV));
}

#[test]
fn resolve_dispute_void_refunds_challenger() {
    let s = setup();
    let env = &s.env;
    s.propose(Q3, &s.adv());
    let c = s.challenge("ADV");
    s.client
        .resolve_dispute(&gdp(env), &Q3, &symbol_short!("ADV"), &false);
    let ev = DisputeResolved {
        series: gdp(env),
        period: Q3,
        label: symbol_short!("ADV"),
        keep: false,
        bond_to: c.clone(),
    };
    assert_eq!(
        env.events().all().filter_by_contract(&s.id),
        std::vec![ev.to_xdr(env, &s.id)]
    );
    assert_eq!(s.balance(&c), BOND * 10);
    assert_eq!(s.balance(&s.id), 0);
    let v = s.client.vintages(&gdp(env), &Q3).get(0).unwrap();
    assert_eq!(v.status, Status::Voided);
    assert_eq!(s.resolve(Policy::FirstPrint), Resolution::Pending);
}

#[test]
fn resolve_dispute_errors() {
    let s = setup();
    let env = &s.env;
    let adv = symbol_short!("ADV");
    assert_eq!(
        s.client.try_resolve_dispute(&gdp(env), &Q3, &adv, &true),
        Err(Ok(Error::VintageNotFound))
    );
    s.propose(Q3, &s.adv());
    assert_eq!(
        s.client.try_resolve_dispute(&gdp(env), &Q3, &adv, &true),
        Err(Ok(Error::NotDisputed))
    );
    s.set_time(T0 + WINDOW);
    assert_eq!(
        s.client.try_resolve_dispute(&gdp(env), &Q3, &adv, &false),
        Err(Ok(Error::NotDisputed))
    );
}

// ---------------------------------------------------------------------------
// set_attestors
// ---------------------------------------------------------------------------

#[test]
fn set_attestors_replaces_keys() {
    let s = setup();
    let env = &s.env;
    let new_keys: std::vec::Vec<SigningKey> = (10..14).map(test_key).collect();
    let pk = pubkeys(env, &new_keys);
    s.client.set_attestors(&pk, &3);
    let ev = AttestorsSet {
        keys: pk.clone(),
        threshold: 3,
    };
    assert_eq!(env.events().all(), std::vec![ev.to_xdr(env, &s.id)]);
    assert_eq!(
        s.client.attestors(),
        AttestorSet {
            keys: pk,
            threshold: 3
        }
    );
    // Old keys no longer verify; three of the new ones do.
    let v = s.adv();
    let old = s.sign(Q3, &v, &[0, 1, 2]);
    assert_host_failure(s.client.try_propose(&gdp(env), &Q3, &v, &old));
    let s2 = Setup {
        env: s.env.clone(),
        id: s.id.clone(),
        client: OracleClient::new(env, &s.id),
        admin: s.admin.clone(),
        keys: new_keys,
        token: s.token.clone(),
    };
    let two = s2.sign(Q3, &v, &[0, 1]);
    assert_eq!(
        s.client.try_propose(&gdp(env), &Q3, &v, &two),
        Err(Ok(Error::ThresholdNotMet))
    );
    let three = s2.sign(Q3, &v, &[0, 2, 3]);
    s.client.propose(&gdp(env), &Q3, &v, &three);
}

#[test]
fn set_attestors_rejects_invalid_config() {
    let s = setup();
    let env = &s.env;
    let three = pubkeys(env, &keys(3));
    let dup = pubkeys(env, &[test_key(0), test_key(0)]);
    let seventeen = pubkeys(env, &keys(17));
    for (k, t) in [(&three, 0u32), (&three, 4), (&dup, 1), (&seventeen, 1)] {
        assert_eq!(
            s.client.try_set_attestors(k, &t),
            Err(Ok(Error::InvalidConfig))
        );
    }
}

// ---------------------------------------------------------------------------
// resolve: SPEC §5.1 policy table, PLAN C3/C6/C8
// ---------------------------------------------------------------------------

#[test]
fn first_print_and_label_follow_finality() {
    let s = setup();
    let env = &s.env;
    assert_eq!(s.resolve(Policy::FirstPrint), Resolution::Pending);
    s.propose(Q3, &s.adv());
    assert_eq!(s.resolve(Policy::FirstPrint), Resolution::Pending);
    assert_eq!(s.resolve(label(env, "ADV")), Resolution::Pending);
    s.set_time(T0 + WINDOW);
    assert_eq!(s.resolve(Policy::FirstPrint), ready(env, 34, "ADV", R_ADV));
    assert_eq!(s.resolve(label(env, "ADV")), ready(env, 34, "ADV", R_ADV));
    s.propose(Q3, &s.second());
    assert_eq!(s.resolve(Policy::FirstPrint), ready(env, 34, "ADV", R_ADV));
    assert_eq!(s.resolve(label(env, "SECOND")), Resolution::Pending);
    assert_eq!(s.resolve(label(env, "THIRD")), Resolution::Pending);
    s.set_time(T0 + 2 * WINDOW);
    assert_eq!(
        s.resolve(label(env, "SECOND")),
        ready(env, 43, "SECOND", R_SECOND)
    );
}

#[test]
fn resolve_errors() {
    let s = setup();
    let env = &s.env;
    assert_eq!(
        s.client
            .try_resolve(&symbol_short!("NOPE"), &Q3, &Policy::FirstPrint),
        Err(Ok(Error::SeriesUnknown))
    );
    assert_eq!(
        s.client.try_resolve(&gdp(env), &Q3, &label(env, "FOURTH")),
        Err(Ok(Error::LabelNotAllowed))
    );
}

#[test]
fn disputed_first_print_is_pending_and_voided_stays_pending() {
    let s = setup();
    let env = &s.env;
    s.propose(Q3, &s.adv());
    s.propose(Q3, &s.second());
    s.challenge("ADV");
    s.set_time(T0 + WINDOW);
    assert_eq!(s.resolve(Policy::FirstPrint), Resolution::Pending);
    assert_eq!(
        s.resolve(label(env, "SECOND")),
        ready(env, 43, "SECOND", R_SECOND)
    );
    s.client
        .resolve_dispute(&gdp(env), &Q3, &symbol_short!("ADV"), &false);
    // A voided first print never falls through to SECOND (PLAN C3).
    assert_eq!(s.resolve(Policy::FirstPrint), Resolution::Pending);
    assert_eq!(s.resolve(label(env, "ADV")), Resolution::Pending);
}

#[test]
fn skipped_labels_resolve_unavailable() {
    let s = setup();
    let env = &s.env;
    s.client.skip_label(&gdp(env), &Q3, &symbol_short!("ADV"));
    assert_eq!(s.resolve(label(env, "ADV")), Resolution::Unavailable);
    s.propose(Q3, &s.second());
    s.set_time(T0 + WINDOW);
    // FirstPrint is the first non-skipped label.
    assert_eq!(
        s.resolve(Policy::FirstPrint),
        ready(env, 43, "SECOND", R_SECOND)
    );

    let all = setup();
    for l in ["ADV", "SECOND", "THIRD"] {
        all.client
            .skip_label(&gdp(&all.env), &Q3, &sym(&all.env, l));
    }
    assert_eq!(all.resolve(Policy::FirstPrint), Resolution::Unavailable);
    all.set_time(R_THIRD + GRACE);
    assert_eq!(all.resolve(Policy::AsOf(R_THIRD)), Resolution::Unavailable);
}

#[test]
fn as_of_waits_for_grace_and_finality() {
    let s = setup();
    let env = &s.env;
    s.propose(Q3, &s.adv());
    s.propose(Q3, &s.second());
    let between = R_ADV + 10;
    // T0 is past between + GRACE, but ADV is still in its window.
    assert!(T0 >= between + GRACE);
    assert_eq!(s.resolve(Policy::AsOf(between)), Resolution::Pending);
    s.set_time(T0 + WINDOW);
    assert_eq!(
        s.resolve(Policy::AsOf(between)),
        ready(env, 34, "ADV", R_ADV)
    );
    assert_eq!(
        s.resolve(Policy::AsOf(R_SECOND)),
        ready(env, 43, "SECOND", R_SECOND)
    );
    // Nothing released by t.
    assert_eq!(s.resolve(Policy::AsOf(R_ADV - 1)), Resolution::Pending);
    // Grace not yet over.
    let late = T0 + WINDOW;
    assert_eq!(
        s.resolve(Policy::AsOf(late - GRACE + 1)),
        Resolution::Pending
    );
    assert_eq!(
        s.resolve(Policy::AsOf(late - GRACE)),
        ready(env, 43, "SECOND", R_SECOND)
    );
}

/// BEA's price index for two months, before and after BEA moved its base year
/// from 2012 to 2017 (ALFRED, series PCEPI). A contract that keeps July 2019 as
/// a constant divides across the two scales.
#[test]
fn two_months_as_of_one_day_are_on_one_scale() {
    let s = setup();
    let env = &s.env;
    let series = sym(env, "US_PCE_PRICE_INDEX");
    let labels = vec![env, sym(env, "BASE_2012"), sym(env, "BASE_2017")];
    s.client
        .register_series(&series, &symbol_short!("index"), &3, &labels);
    // 08:30 in Washington on 2022-09-30, 2023-08-31 and 2023-09-29.
    let (sep_2022, aug_2023, sep_2023) = (1_664_541_000, 1_693_485_000, 1_695_990_600);
    for (i, (period, label, value, released_at)) in [
        (201907, "BASE_2012", 110_094, sep_2022),
        (201907, "BASE_2017", 103_608, sep_2023),
        (202307, "BASE_2012", 127_445, aug_2023),
        (202307, "BASE_2017", 120_478, sep_2023),
    ]
    .into_iter()
    .enumerate()
    {
        let v = attested(env, label, value, released_at, i as u8 + 1);
        let sigs = s.sign_attempt(&series, period, 0, &v, &[0, 1]);
        s.client.propose(&series, &period, &v, &sigs);
    }
    s.set_time(T0 + WINDOW);
    let index = |period: u32, day: u64| match s.client.resolve(&series, &period, &Policy::AsOf(day))
    {
        Resolution::Ready(value, _, _) => value,
        other => panic!("{period} as of {day}: {other:?}"),
    };
    let ratio = |now: i128, then: i128| now * 1_000 / then;
    let before = sep_2023 - 1;
    assert_eq!(ratio(index(202307, before), index(201907, before)), 1_157);
    assert_eq!(
        ratio(index(202307, sep_2023), index(201907, sep_2023)),
        1_162
    );
    // The new index over the old constant.
    assert_eq!(ratio(index(202307, sep_2023), 110_094), 1_094);
}

#[test]
fn as_of_is_pending_while_any_included_vintage_is_disputed() {
    let s = setup();
    let env = &s.env;
    s.propose(Q3, &s.adv());
    s.propose(Q3, &s.second());
    s.challenge("SECOND");
    s.set_time(T0 + WINDOW);
    assert_eq!(s.resolve(Policy::AsOf(R_SECOND)), Resolution::Pending);
    assert_eq!(
        s.resolve(Policy::AsOf(R_SECOND - 1)),
        ready(env, 34, "ADV", R_ADV)
    );
    s.client
        .resolve_dispute(&gdp(env), &Q3, &symbol_short!("SECOND"), &false);
    // Voided records are ignored.
    assert_eq!(
        s.resolve(Policy::AsOf(R_SECOND)),
        ready(env, 34, "ADV", R_ADV)
    );
}

#[test]
fn resolve_extends_ttl() {
    let s = setup();
    let env = &s.env;
    s.propose(Q3, &s.adv());
    let seq = env.ledger().sequence();
    env.ledger()
        .set_sequence_number(seq + TTL_EXTEND_TO - TTL_THRESHOLD + 10);
    let ttl = |k: DataKey| env.as_contract(&s.id, || env.storage().persistent().get_ttl(&k));
    assert!(ttl(DataKey::Period(gdp(env), Q3)) < TTL_THRESHOLD);
    s.resolve(Policy::FirstPrint);
    assert_eq!(ttl(DataKey::Period(gdp(env), Q3)), TTL_EXTEND_TO);
    assert_eq!(ttl(DataKey::Series(gdp(env))), TTL_EXTEND_TO);
    let instance = env.as_contract(&s.id, || env.storage().instance().get_ttl());
    assert_eq!(instance, TTL_EXTEND_TO);
}

#[test]
fn reads_compute_status_without_writing() {
    let s = setup();
    let env = &s.env;
    s.propose(Q3, &s.adv());
    s.set_time(T0 + WINDOW);
    assert_eq!(
        s.client
            .period(&gdp(env), &Q3)
            .vintages
            .get(0)
            .unwrap()
            .status,
        Status::Final
    );
    let stored: PeriodState = env.as_contract(&s.id, || {
        env.storage()
            .persistent()
            .get(&DataKey::Period(gdp(env), Q3))
            .unwrap()
    });
    assert_eq!(stored.vintages.get(0).unwrap().status, Status::Proposed);
}
