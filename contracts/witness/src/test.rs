//! Tests with tokens made like GitHub's and signed with a key of their own, and
//! with a real one. The oracle, and the market that asks this contract instead
//! of the oracle, are the real contracts.
extern crate std;

use super::*;
use fp_market::{Cmp, MarketContract, MarketContractClient, Side, State, Terms};
use fp_oracle::{Oracle as OracleContract, OracleClient as RealOracleClient};
use fp_testkit::{check_renewal, gov, pubkeys, test_key, Claim, SigningKey};
use fp_types::VintageInput;
use num_bigint::BigUint;
use sha2::{Digest, Sha256};
use soroban_sdk::{
    testutils::{
        storage::{Instance as _, Persistent as _},
        Address as _, Events as _, Ledger as _,
    },
    token::{StellarAssetClient, TokenClient},
    vec, Event,
};
use std::{format, string::ToString, vec::Vec as StdVec};

/// A 2048-bit RSA key made for these tests. Its private half stands here too, so
/// it is good for nothing else.
const MODULUS: &str = "\
     d07b8e401760af80f5004cf12b63d79e1731a0b148cd176f47572984bc101865\
     9e50f338e12af9611e98486461a4a3b3e1d9807fdc506b3bf813967333ebe4c5\
     ed68b0511e0ded125028ce6ffc49e64b5f1a224dbf4caae163a8511c72f4a60a\
     f94e6feeac574264eefc885544948b819f759dda208d4d8d10b7894220d83da7\
     bcd47ac6f19c11c0d40255b9c07f5c03cad76859048038240f9efe26a1561cf7\
     1582a5e2b8dc39ec2ef66b0433b0339d74e4832185eedbda07a9bfdf46168742\
     0c94fe9037686afc456e5456b3556f8e248dc1799562e990d1b1c21ac54dc91e\
     bc7f981bd7d3777d35908633d8a12cf5e0b25b230d5fe8b074b339d4271c7ad9";
const PRIVATE: &str = "\
     523294b8423f5592e385f5d0144a6e259f816a98db5a39461f7b871c1545c748\
     b16dbb278ee771a14ffdbc750f666940afe82058c9154fe23a02070c6ec92fce\
     b5b6d3e5779308087360535c25bd4136304dce7e96d0f4829ed72afbab7b37c8\
     15d94e1a6d0a8e5bdb39e7caae9a5e9281bb4ebc449f51972fa31d53dc3d45b9\
     1976df42efda86eadfde94b8f170aafde3cff31f6154f31348b9290797d4c96a\
     f010d918e7bc856fa08b58dddc533b947b78c38c09dafbeb3e1f95dd9e3479eb\
     f3d7aae052875efdf9c4d5428107149d7c26053a934c538454c8632b43162b18\
     7c726008a30885f115b96e30266e864f3417b069a99e6f4652f1e3a6e81d87dd";
const WORKFLOW: &str = "bilgin-kocak/first-print/.github/workflows/witness.yml@\
                        e8af58a0675a5312679f92f54b385e413a21a97f";
/// GitHub's number of the account whose run an answer needs, and another one.
const OWNER: u64 = 30844607;
const OTHER: u64 = 65;
const RUN: u64 = 52927025635;

const Q3: u32 = 20263;
const ADV: u64 = 1_793_277_000; // 2026-10-29 12:30 UTC
const SECOND: u64 = 1_795_613_400; // 2026-11-25 13:30 UTC
const NOW: u64 = 1_798_113_700; // 2026-12-24 12:01:40 UTC
const WINDOW: u64 = 3_600;

fn bytes(hex: &str) -> [u8; 256] {
    let number = BigUint::parse_bytes(hex.as_bytes(), 16).unwrap();
    let digits = number.to_bytes_be();
    let mut out = [0; 256];
    out[256 - digits.len()..].copy_from_slice(&digits);
    out
}

fn base64url(data: &[u8]) -> std::string::String {
    let digits = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut out = std::string::String::new();
    for three in data.chunks(3) {
        let bits = three
            .iter()
            .enumerate()
            .fold(0, |n, (i, b)| n | u32::from(*b) << (16 - 8 * i));
        for i in 0..=three.len() {
            out.push(digits[(bits >> (18 - 6 * i) & 63) as usize].into());
        }
    }
    out
}

/// The RSA signature of a text (RFC 8017, 8.2.1).
fn rsa_sign(text: &str) -> [u8; 256] {
    let mut hex = "0001".to_string() + &"ff".repeat(202) + "00";
    hex += "3031300d060960864801650304020105000420";
    for b in Sha256::digest(text) {
        hex += &format!("{b:02x}");
    }
    let message = BigUint::from_bytes_be(&bytes(&hex));
    let [n, d] = [MODULUS, PRIVATE].map(|x| BigUint::from_bytes_be(&bytes(x)));
    bytes(&message.modpow(&d, &n).to_str_radix(16))
}

/// What GitHub writes into a token. The names are its own, in its order.
#[derive(Clone)]
struct Job {
    aud: std::string::String,
    iss: std::string::String,
    job_workflow_ref: std::string::String,
    /// The branch. Whoever starts the job chooses its name.
    branch: std::string::String,
    repository: std::string::String,
    owner: u64,
    run: u64,
    runner_environment: std::string::String,
}

impl Job {
    /// A run of the right code on GitHub's machine, for the account that an
    /// answer needs.
    fn new(aud: std::string::String) -> Job {
        Job {
            aud,
            iss: "https://token.actions.githubusercontent.com".into(),
            job_workflow_ref: WORKFLOW.into(),
            branch: "refs/heads/main".into(),
            repository: "bilgin-kocak/first-print".into(),
            owner: OWNER,
            run: RUN,
            runner_environment: "github-hosted".into(),
        }
    }

    fn by(mut self, repository: &str, owner: u64, run: u64) -> Job {
        self.repository = repository.into();
        self.owner = owner;
        self.run = run;
        self
    }

    fn json(&self) -> std::string::String {
        let Job {
            aud,
            iss,
            job_workflow_ref,
            branch,
            repository,
            owner,
            run,
            runner_environment,
        } = self;
        let branch = branch.replace('"', "\\\"");
        format!(
            r#"{{"actor":"someone","aud":"{aud}","exp":1798704001,"iat":1798703701,"iss":"{iss}","job_workflow_ref":"{job_workflow_ref}","ref":"{branch}","repository":"{repository}","repository_id":"1504724966","repository_owner_id":"{owner}","run_id":"{run}","runner_environment":"{runner_environment}"}}"#
        )
    }

    fn token(&self) -> std::string::String {
        signed(&self.json())
    }
}

/// A token with this content and the test key's signature.
fn signed(json: &str) -> std::string::String {
    let header = r#"{"alg":"RS256","kid":"test","typ":"JWT"}"#;
    let text = [header, json]
        .map(|part| base64url(part.as_bytes()))
        .join(".");
    let signature = base64url(&rsa_sign(&text));
    [text, signature].join(".")
}

/// The audience for these claims or keys.
fn audience(kind: &str, results: &[&[u8]]) -> std::string::String {
    let hash = Sha256::digest(results.concat());
    kind.to_string()
        + &hash
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<std::string::String>()
}

struct Setup {
    env: Env,
    keys: StdVec<SigningKey>,
    oracle: RealOracleClient<'static>,
    witness: WitnessClient<'static>,
}

fn github_keys(env: &Env) -> Vec<BytesN<256>> {
    vec![env, BytesN::from_array(env, &bytes(MODULUS))]
}

fn setup() -> Setup {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(NOW);
    let keys: StdVec<SigningKey> = (0..3).map(test_key).collect();
    let public = pubkeys(&env, &keys);
    let (admin, bond_token) = (Address::generate(&env), Address::generate(&env));
    let id = env.register(
        OracleContract,
        (admin, public, 2u32, WINDOW, bond_token, 0i128, 0u64),
    );
    let oracle = RealOracleClient::new(&env, &id);
    let labels = ["ADV", "SECOND", "THIRD"].map(|l| Symbol::new(&env, l));
    oracle.register_series(
        &gdp(&env),
        &symbol_short!("pct"),
        &1,
        &Vec::from_array(&env, labels),
    );
    let workflow = String::from_str(&env, WORKFLOW);
    let id = env.register(
        Witness,
        (&oracle.address, workflow, OWNER, github_keys(&env)),
    );
    Setup {
        witness: WitnessClient::new(&env, &id),
        env,
        keys,
        oracle,
    }
}

fn gdp(env: &Env) -> Symbol {
    Symbol::new(env, "US_REAL_GDP_SAAR")
}

impl Setup {
    fn label(&self, l: &str) -> Policy {
        Policy::Label(Symbol::new(&self.env, l))
    }

    /// Puts a figure on the oracle with the signatures of all three attestors,
    /// and returns the claim that they signed.
    fn propose(&self, v: &VintageInput, attempt: u32) -> [u8; 32] {
        let (env, series) = (&self.env, gdp(&self.env));
        let claim = Claim {
            oracle: &self.oracle.address,
            series: &series,
            period: Q3,
            attempt,
            input: v,
        };
        let sigs = claim.sign(env, &self.keys, &[0, 1, 2]);
        self.oracle.propose(&series, &Q3, v, &sigs);
        let network = env.ledger().network_id();
        let bytes = canonical_claim(env, &network, claim.oracle, &series, Q3, attempt, v);
        claim_message(env, &bytes).to_array()
    }

    /// The advance estimate of Q3 2026, final.
    fn adv(&self) -> [u8; 32] {
        let claim = self.propose(&gov(&self.env, "ADV", 34, ADV, 1), 0);
        self.pass(WINDOW);
        claim
    }

    fn pass(&self, seconds: u64) {
        let now = self.env.ledger().timestamp();
        self.env.ledger().set_timestamp(now + seconds);
    }

    fn claims(&self, claims: &[[u8; 32]]) -> Vec<BytesN<32>> {
        Vec::from_iter(
            &self.env,
            claims.iter().map(|c| BytesN::from_array(&self.env, c)),
        )
    }

    /// Hands in this token for these claims.
    fn hand_in(&self, token: &str, claims: &[[u8; 32]]) -> Result<Run, Error> {
        let token = Bytes::from_slice(&self.env, token.as_bytes());
        match self.witness.try_confirm(&token, &0, &self.claims(claims)) {
            Ok(run) => Ok(run.unwrap()),
            Err(e) => Err(e.unwrap()),
        }
    }

    /// A run that arrived at these claims.
    fn job(&self, claims: &[[u8; 32]]) -> Job {
        let claims: StdVec<&[u8]> = claims.iter().map(|c| c.as_slice()).collect();
        Job::new(audience("first-print:", &claims))
    }

    fn confirm(&self, claims: &[[u8; 32]]) -> Result<Run, Error> {
        self.hand_in(&self.job(claims).token(), claims)
    }

    fn answer(&self, policy: Policy) -> Resolution {
        self.witness.resolve(&gdp(&self.env), &Q3, &policy)
    }

    fn ready(&self, value: i128, label: &str, released_at: u64) -> Resolution {
        Resolution::Ready(value, Symbol::new(&self.env, label), released_at)
    }

    fn runs(&self, label: &str) -> StdVec<Run> {
        let label = Symbol::new(&self.env, label);
        self.witness
            .runs(&gdp(&self.env), &Q3, &label)
            .iter()
            .collect()
    }
}

// ---------------------------------------------------------------------------
// Answers
// ---------------------------------------------------------------------------

#[test]
fn an_answer_needs_github_s_signature() {
    let s = setup();
    let claim = s.adv();
    let adv = s.ready(34, "ADV", ADV);
    assert_eq!(s.oracle.resolve(&gdp(&s.env), &Q3, &s.label("ADV")), adv);
    assert_eq!(s.answer(s.label("ADV")), Resolution::Pending);
    assert_eq!(s.answer(Policy::FirstPrint), Resolution::Pending);
    assert!(s.runs("ADV").is_empty());

    let run = s.confirm(&[claim]).unwrap();
    let expected = Run {
        repository: String::from_str(&s.env, "bilgin-kocak/first-print"),
        owner: OWNER,
        id: RUN,
        at: NOW + WINDOW,
    };
    assert_eq!(run, expected);
    assert_eq!(s.answer(s.label("ADV")), adv);
    assert_eq!(s.answer(Policy::FirstPrint), adv);
    assert_eq!(s.runs("ADV"), [run]);
}

/// The point of the contract: all of the oracle's keys together can't bring in a
/// figure that the document doesn't have.
#[test]
fn all_the_keys_together_cannot_bring_in_a_false_figure() {
    let s = setup();
    // The run read 3.4 in the document. The attestors sign 9.9 for it.
    let (truth, lie) = [34, 99].map(|v| gov(&s.env, "ADV", v, ADV, 1)).into();
    let series = gdp(&s.env);
    let network = s.env.ledger().network_id();
    let truth = canonical_claim(&s.env, &network, &s.oracle.address, &series, Q3, 0, &truth);
    s.confirm(&[claim_message(&s.env, &truth).to_array()])
        .unwrap();
    s.propose(&lie, 0);
    s.pass(WINDOW);
    let believed = s.ready(99, "ADV", ADV);
    assert_eq!(s.oracle.resolve(&series, &Q3, &s.label("ADV")), believed);
    s.pass(365 * 24 * 3_600);
    assert_eq!(s.answer(s.label("ADV")), Resolution::Pending);
    assert!(s.runs("ADV").is_empty());
}

/// Every field of the record counts, not only the value.
#[test]
fn a_run_confirms_one_exact_record() {
    let s = setup();
    let confirmed = s.adv();
    let v = gov(&s.env, "ADV", 34, ADV, 1);
    let (series, network) = (gdp(&s.env), s.env.ledger().network_id());
    let claim = |oracle: &Address, period, attempt, v: &VintageInput| {
        let claim = canonical_claim(&s.env, &network, oracle, &series, period, attempt, v);
        claim_message(&s.env, &claim).to_array()
    };
    let oracle = &s.oracle.address;
    assert_eq!(claim(oracle, Q3, 0, &v), confirmed);
    let later = VintageInput {
        released_at: ADV + 1,
        ..v.clone()
    };
    for other in [
        claim(&s.witness.address, Q3, 0, &v),
        claim(oracle, Q3 + 1, 0, &v),
        claim(oracle, Q3, 1, &v),
        claim(oracle, Q3, 0, &later),
        claim(oracle, Q3, 0, &gov(&s.env, "SECOND", 34, ADV, 1)),
    ] {
        s.confirm(&[other]).unwrap();
        assert_eq!(s.answer(s.label("ADV")), Resolution::Pending);
    }
}

#[test]
fn the_oracle_s_own_rules_still_hold() {
    let s = setup();
    let adv = s.propose(&gov(&s.env, "ADV", 34, ADV, 1), 0);
    s.confirm(&[adv]).unwrap();
    // Still open to a challenge.
    assert_eq!(s.answer(s.label("ADV")), Resolution::Pending);
    s.pass(WINDOW);
    assert_eq!(s.answer(s.label("ADV")), s.ready(34, "ADV", ADV));
    // Not out yet.
    assert_eq!(s.answer(s.label("SECOND")), Resolution::Pending);
}

#[test]
fn a_figure_that_was_thrown_out_needs_a_new_run() {
    let s = setup();
    let v = gov(&s.env, "ADV", 34, ADV, 1);
    let first = s.propose(&v, 0);
    s.confirm(&[first]).unwrap();
    let (series, label) = (gdp(&s.env), Symbol::new(&s.env, "ADV"));
    let reason = BytesN::from_array(&s.env, &[7; 32]);
    let challenger = Address::generate(&s.env);
    s.oracle
        .challenge(&challenger, &series, &Q3, &label, &reason);
    assert_eq!(s.answer(s.label("ADV")), Resolution::Pending);
    s.oracle.resolve_dispute(&series, &Q3, &label, &false);
    assert_eq!(s.answer(s.label("ADV")), Resolution::Pending);
    assert!(s.runs("ADV").is_empty());

    let second = s.propose(&v, 1);
    s.pass(WINDOW);
    assert_eq!(s.answer(s.label("ADV")), Resolution::Pending);
    s.confirm(&[second]).unwrap();
    assert_eq!(s.answer(s.label("ADV")), s.ready(34, "ADV", ADV));
}

/// On the oracle, the first print is then the next estimate. Here the admin
/// would be choosing by cancelling the first one.
#[test]
fn a_cancelled_first_release_has_no_first_print() {
    let s = setup();
    let series = gdp(&s.env);
    s.oracle.skip_label(&series, &Q3, &symbol_short!("ADV"));
    let second = s.propose(&gov(&s.env, "SECOND", 43, SECOND, 2), 0);
    s.pass(WINDOW);
    s.confirm(&[second]).unwrap();
    let (first, answer) = (Policy::FirstPrint, s.ready(43, "SECOND", SECOND));
    assert_eq!(s.oracle.resolve(&series, &Q3, &first), answer);
    assert_eq!(s.answer(first), Resolution::Unavailable);
    assert_eq!(s.answer(s.label("ADV")), Resolution::Unavailable);
    assert_eq!(s.answer(s.label("SECOND")), answer);
}

/// An oracle that gives an answer and has nothing on record behind it.
#[contract]
struct AllTalk;

#[contractimpl]
impl AllTalk {
    pub fn resolve(_env: Env, _series: Symbol, _period: u32, _policy: Policy) -> Resolution {
        Resolution::Ready(60, symbol_short!("ADV"), ADV)
    }

    pub fn period(env: Env, _series: Symbol, _period: u32) -> PeriodState {
        PeriodState {
            vintages: Vec::new(&env),
            skipped: Vec::new(&env),
        }
    }
}

#[test]
fn an_answer_without_a_record_counts_for_nothing() {
    let env = Env::default();
    let oracle = env.register(AllTalk, ());
    let workflow = String::from_str(&env, WORKFLOW);
    let id = env.register(Witness, (oracle, workflow, OWNER, github_keys(&env)));
    let witness = WitnessClient::new(&env, &id);
    let first = Policy::Label(symbol_short!("ADV"));
    assert_eq!(
        witness.resolve(&gdp(&env), &Q3, &first),
        Resolution::Pending
    );
    assert!(witness
        .runs(&gdp(&env), &Q3, &symbol_short!("ADV"))
        .is_empty());
}

/// Whoever holds the keys could leave out the latest version.
#[test]
fn there_is_no_latest_version_here() {
    let s = setup();
    let adv = s.adv();
    s.confirm(&[adv]).unwrap();
    let as_of = Policy::AsOf(ADV);
    let believed = s.oracle.resolve(&gdp(&s.env), &Q3, &as_of);
    assert_eq!(believed, s.ready(34, "ADV", ADV));
    assert_eq!(s.answer(as_of), Resolution::Unavailable);
}

#[test]
fn the_series_is_the_oracle_s() {
    let s = setup();
    let series = gdp(&s.env);
    assert_eq!(s.witness.series(&series), s.oracle.series(&series));
    assert!(s.witness.try_series(&symbol_short!("NONE")).is_err());
}

/// A market made for the oracle works with this contract as it is.
#[test]
fn a_market_that_asks_the_witness_refunds_a_false_figure_and_pays_a_true_one() {
    let s = setup();
    let env = &s.env;
    let asset = env
        .register_stellar_asset_contract_v2(Address::generate(env))
        .address();
    let id = env.register(MarketContract, (&s.witness.address, &asset));
    let market = MarketContractClient::new(env, &id);
    let [yes, no] = [(); 2].map(|_| Address::generate(env));
    for a in [&yes, &no] {
        StellarAssetClient::new(env, &asset).mint(a, &1_000);
    }
    let open = |label: &str| {
        let terms = Terms {
            oracle: s.witness.address.clone(),
            series: gdp(env),
            period: Q3,
            policy: s.label(label),
            cmp: Cmp::Gt,
            threshold: 40,
            scale: 1,
            token: asset.clone(),
            betting_closes_at: env.ledger().timestamp() + 10,
            resolve_by: env.ledger().timestamp() + 7_200,
            question: String::from_str(env, "Did the US grow by more than 4%?"),
        };
        let id = market.create(&yes, &terms);
        market.bet(&yes, &id, &Side::Yes, &100);
        market.bet(&no, &id, &Side::No, &300);
        id
    };

    // The attestors sign 9.9 for the advance estimate, and no run arrives there.
    let false_one = open("ADV");
    s.propose(&gov(env, "ADV", 99, ADV, 1), 0);
    s.pass(WINDOW);
    let not_ready = Err(Ok(fp_market::Error::NotReady));
    assert_eq!(market.try_settle(&false_one), not_ready);
    s.pass(WINDOW);
    assert_eq!(market.settle(&false_one), State::Void);
    assert_eq!(market.claim(&yes, &false_one), 100);
    assert_eq!(market.claim(&no, &false_one), 300);

    let true_one = open("SECOND");
    let second = s.propose(&gov(env, "SECOND", 43, SECOND, 2), 0);
    s.pass(WINDOW);
    assert_eq!(market.try_settle(&true_one), not_ready);
    s.confirm(&[second]).unwrap();
    assert_eq!(market.settle(&true_one), State::Resolved(Side::Yes));
    assert_eq!(market.claim(&yes, &true_one), 400);
    assert_eq!(TokenClient::new(env, &asset).balance(&yes), 1_300);
}

// ---------------------------------------------------------------------------
// Tokens
// ---------------------------------------------------------------------------

#[derive(serde::Deserialize)]
struct Vector {
    keys: StdVec<Key>,
    key: u32,
    workflow: std::string::String,
    claims: StdVec<std::string::String>,
    repository: std::string::String,
    owner: u64,
    run: u64,
    token: std::string::String,
}

#[derive(serde::Deserialize)]
struct Key {
    modulus: std::string::String,
}

/// GitHub's own keys and one of its tokens.
#[test]
fn takes_a_real_token_from_github() {
    let s = setup();
    let env = &s.env;
    let file = include_str!("../../../fixtures/vectors/job-token.json");
    let v: Vector = serde_json::from_str(file).unwrap();
    let keys = v
        .keys
        .iter()
        .map(|k| BytesN::from_array(env, &bytes(&k.modulus)));
    let keys = Vec::from_iter(env, keys);
    let args = (
        &s.oracle.address,
        String::from_str(env, &v.workflow),
        v.owner,
        keys,
    );
    let witness = WitnessClient::new(env, &env.register(Witness, args));
    let claims = v.claims.iter().map(|hex| {
        let all = bytes(hex);
        BytesN::from_array(env, all[224..].try_into().unwrap())
    });
    let claims = Vec::from_iter(env, claims);
    let token = Bytes::from_slice(env, v.token.as_bytes());

    let run = witness.confirm(&token, &v.key, &claims);
    assert_eq!(run.repository, String::from_str(env, &v.repository));
    assert_eq!((run.owner, run.id, run.at), (v.owner, v.run, NOW));
    // Each key is one of its own.
    for other in 0..v.keys.len() as u32 {
        let again = witness.try_confirm(&token, &other, &claims);
        let why = if other == v.key {
            Error::NothingNew
        } else {
            Error::BadSignature
        };
        assert_eq!(again, Err(Ok(why)));
    }
}

#[test]
fn a_token_that_github_did_not_sign_is_refused() {
    let s = setup();
    let claim = [s.adv()];
    let job = s.job(&claim);
    let token = job.token();
    let (text, signature) = token.rsplit_once('.').unwrap();

    // Another content under the same signature.
    let (header, _) = text.split_once('.').unwrap();
    let other = base64url(job.clone().by("a/b", OTHER, 1).json().as_bytes());
    let forged = [header, &other, signature].join(".");
    assert_eq!(s.hand_in(&forged, &claim), Err(Error::BadSignature));

    // Numbers that aren't a signature.
    for number in ["0", "1", MODULUS] {
        let forged = [text, &base64url(&bytes(number))].join(".");
        assert_eq!(s.hand_in(&forged, &claim), Err(Error::BadSignature));
    }

    // A signature plus the modulus leaves the same remainder. Where the sum has
    // no more than 2048 bits, it would be a second signature of the same text.
    let n = BigUint::from_bytes_be(&bytes(MODULUS));
    let second = (1..).find_map(|run| {
        let token = job.clone().by("a/b", OWNER, run).token();
        let (text, _) = token.rsplit_once('.')?;
        let sum = BigUint::from_bytes_be(&rsa_sign(text)) + &n;
        let digits = (sum.bits() <= 2048).then(|| bytes(&sum.to_str_radix(16)))?;
        Some([text, &base64url(&digits)].join("."))
    });
    assert_eq!(
        s.hand_in(&second.unwrap(), &claim),
        Err(Error::BadSignature)
    );
    let bytes = Bytes::from_slice(&s.env, token.as_bytes());
    let unknown = s.witness.try_confirm(&bytes, &1, &s.claims(&claim));
    assert_eq!(unknown, Err(Ok(Error::UnknownKey)));
    assert!(s.hand_in(&token, &claim).is_ok());
}

#[test]
fn what_is_not_made_like_a_token_is_refused() {
    let s = setup();
    let claim = [s.adv()];
    let token = s.job(&claim).token();
    let parts: StdVec<&str> = token.split('.').collect();
    let [header, json, signature] = parts[..] else {
        panic!()
    };
    let short = &signature[..signature.len() - 2];
    let long = signature.to_string() + "AA";
    for bad in [
        "".to_string(),
        "no token".to_string(),
        [header, json].join("."),
        [header, json, ""].join("."),
        [header, json, short].join("."),
        [header, json, &long].join("."),
        [header, json, signature, signature].join("."),
        [header, json, &signature.replacen(&signature[..1], "+", 1)].join("."),
        [header, &json.replacen(&json[..1], "=", 1), signature].join("."),
        // Too long for the contract, whatever it says.
        "a".repeat(4_097),
        header.to_string()
            + "."
            + &"a".repeat(4_096 - token.len() + json.len() + 1)
            + "."
            + signature,
    ] {
        assert_eq!(s.hand_in(&bad, &claim), Err(Error::NotAToken), "{bad}");
    }
    // One that is as long as fits is read.
    let room = "a".repeat(4_096 - token.len() + json.len());
    let full = [header, &room, signature].join(".");
    assert_eq!(full.len(), 4_096);
    assert_eq!(s.hand_in(&full, &claim), Err(Error::BadSignature));
}

/// Every field that the contract reads has to be there, with a value that it
/// can read.
#[test]
fn a_token_without_one_of_the_fields_is_refused() {
    let s = setup();
    let claim = [s.adv()];
    let json = s.job(&claim).json();
    for name in [
        "aud",
        "iss",
        "job_workflow_ref",
        "repository",
        "repository_owner_id",
        "run_id",
        "runner_environment",
    ] {
        let without = json.replace(&format!("\"{name}\":"), "\"another\":");
        assert_ne!(without, json);
        assert_eq!(
            s.hand_in(&signed(&without), &claim),
            Err(Error::NotAToken),
            "{name}"
        );
    }
    for (number, other) in [(OWNER, "many"), (RUN, "-1")] {
        let other = json.replace(&number.to_string(), other);
        assert_eq!(s.hand_in(&signed(&other), &claim), Err(Error::NotAToken));
    }
}

#[test]
fn a_run_of_anything_else_is_refused() {
    let s = setup();
    let claims = [s.adv(), [9; 32]];
    let job = s.job(&claims);
    let with = |change: &dyn Fn(&mut Job)| {
        let mut job = job.clone();
        change(&mut job);
        s.hand_in(&job.token(), &claims)
    };
    let issuer = |j: &mut Job| j.iss = "https://token.example.com".into();
    assert_eq!(with(&issuer), Err(Error::OtherIssuer));
    for workflow in [
        // Another commit, a branch, another file, another repository.
        WORKFLOW.replace("e8af", "e8ae"),
        WORKFLOW.split('@').next().unwrap().to_string() + "@refs/heads/main",
        WORKFLOW.replace("witness.yml", "other.yml"),
        WORKFLOW.replace("bilgin-kocak", "someone"),
        WORKFLOW.to_string() + "0",
    ] {
        let refused = with(&|j| j.job_workflow_ref = workflow.clone());
        assert_eq!(refused, Err(Error::OtherCode), "{workflow}");
    }
    let own_machine = |j: &mut Job| j.runner_environment = "self-hosted".into();
    assert_eq!(with(&own_machine), Err(Error::OtherMachine));

    // The run arrived at these two claims, in this order.
    let token = job.token();
    let [a, b] = claims;
    let others: [&[[u8; 32]]; 5] = [&[], &[a], &[b, a], &[a, b, b], &[a, [8; 32]]];
    for other in others {
        assert_eq!(s.hand_in(&token, other), Err(Error::OtherResult));
    }
    let keys = audience("first-print-keys:", &[&a, &b]);
    assert_eq!(with(&|j| j.aud = keys.clone()), Err(Error::OtherResult));
    assert!(s.hand_in(&token, &claims).is_ok());
}

/// Whoever starts a job chooses the branch's name. GitHub puts a backslash
/// before a quotation mark in it, so it stays inside its own field.
#[test]
fn a_branch_s_name_cannot_pass_for_another_field() {
    let s = setup();
    let claim = [s.adv()];
    let mut job = s.job(&[[9; 32]]);
    let wanted = s.job(&claim).aud;
    job.branch = format!("x\",\"aud\":\"{wanted}\",\"y\":\"");
    // Before the real field, where it would be found first.
    let json = job.json();
    let (branch, aud) = (json.find("\"ref\"").unwrap(), json.find("\"aud\"").unwrap());
    let end = json[branch..].find(",\"repository\"").unwrap() + branch;
    let field = &json[branch..end];
    let first = json[..aud].to_string() + field + "," + &json[aud..branch] + &json[end + 1..];
    for json in [json.clone(), first] {
        assert_eq!(s.hand_in(&signed(&json), &claim), Err(Error::OtherResult));
    }
}

// ---------------------------------------------------------------------------
// Runs
// ---------------------------------------------------------------------------

#[test]
fn another_account_s_run_is_listed_but_an_answer_needs_ours() {
    let s = setup();
    let claim = [s.adv()];
    let other = s.job(&claim).by("octo-org/octo-repo", OTHER, 7).token();
    let theirs = s.hand_in(&other, &claim).unwrap();
    assert_eq!(
        theirs.repository,
        String::from_str(&s.env, "octo-org/octo-repo")
    );
    assert_eq!((theirs.owner, theirs.id), (OTHER, 7));
    assert_eq!(s.answer(s.label("ADV")), Resolution::Pending);

    let ours = s.confirm(&claim).unwrap();
    assert_eq!(s.answer(s.label("ADV")), s.ready(34, "ADV", ADV));
    assert_eq!(s.runs("ADV"), [ours, theirs]);
}

/// Several repositories of one account aren't several witnesses.
#[test]
fn an_account_counts_once() {
    let s = setup();
    let (first, second) = (s.adv(), [9; 32]);
    let run = s.confirm(&[first]).unwrap();
    assert_eq!(
        s.env.events().all().filter_by_contract(&s.witness.address),
        [Confirmed {
            run: run.clone(),
            claims: s.claims(&[first])
        }
        .to_xdr(&s.env, &s.witness.address)]
    );
    assert_eq!(s.confirm(&[first]), Err(Error::NothingNew));
    let again = s.job(&[first]).by("bilgin-kocak/another", OWNER, RUN + 1);
    assert_eq!(s.hand_in(&again.token(), &[first]), Err(Error::NothingNew));

    // With something new beside it, the rest of the token counts. A claim that
    // stands there twice counts once.
    let both = [first, second, second];
    let run = s.hand_in(&s.job(&both).token(), &both).unwrap();
    assert_eq!(
        s.env.events().all().filter_by_contract(&s.witness.address),
        [Confirmed {
            run,
            claims: s.claims(&[second])
        }
        .to_xdr(&s.env, &s.witness.address)]
    );
    assert_eq!(s.runs("ADV").len(), 1);
}

/// Others can fill their list, but not make our own run dearer: a transaction may
/// only write so much.
#[test]
fn a_full_list_of_others_does_not_get_in_the_way_of_ours() {
    let cost_of_ours = |s: &Setup, claim: &[[u8; 32]]| {
        s.confirm(claim).unwrap();
        let used = s.env.cost_estimate().resources();
        (used.write_entries, used.write_bytes)
    };
    let alone = setup();
    let alone = cost_of_ours(&alone, &[alone.adv()]);

    let s = setup();
    let claim = [s.adv()];
    let other = |i: u32| {
        let owner = OTHER + u64::from(i);
        let job = s.job(&claim).by("octo-org/octo-repo", owner, 7);
        s.hand_in(&job.token(), &claim)
    };
    for i in 0..MAX_OTHERS {
        assert!(other(i).is_ok());
    }
    assert_eq!(other(MAX_OTHERS), Err(Error::NothingNew));
    assert_eq!(s.answer(s.label("ADV")), Resolution::Pending);
    assert_eq!(cost_of_ours(&s, &claim), alone);
    assert_eq!(s.answer(s.label("ADV")), s.ready(34, "ADV", ADV));
    assert_eq!(s.runs("ADV").len() as u32, MAX_OTHERS + 1);
}

// ---------------------------------------------------------------------------
// GitHub's keys
// ---------------------------------------------------------------------------

/// A 2048-bit odd number, as good as a key for a list of them.
fn a_key(env: &Env, last: u8) -> BytesN<256> {
    let mut key = [0xc3; 256];
    key[255] = last | 1;
    BytesN::from_array(env, &key)
}

#[test]
fn starts_with_keys_only() {
    let s = setup();
    let env = &s.env;
    let config = s.witness.config();
    assert_eq!(config.oracle, s.oracle.address);
    assert_eq!(config.workflow, String::from_str(env, WORKFLOW));
    assert_eq!((config.owner, config.keys_from), (OWNER, 0));
    assert_eq!(config.keys, github_keys(env));
    let hash: [u8; 32] = Sha256::digest(bytes(MODULUS)).into();
    assert_eq!(config.first_keys.to_array(), hash);

    let mut even = a_key(env, 1).to_array();
    even[255] = 2;
    let mut short = a_key(env, 1).to_array();
    short[0] = 0x7f;
    let good = a_key(env, 1);
    for bad in [
        vec![env],
        vec![env, BytesN::from_array(env, &even)],
        vec![env, good.clone(), BytesN::from_array(env, &short)],
    ] {
        let refused = env.as_contract(&s.witness.address, || {
            let workflow = String::from_str(env, WORKFLOW);
            Witness::__constructor(env.clone(), s.oracle.address.clone(), workflow, OWNER, bad)
        });
        assert_eq!(refused, Err(Error::InvalidKeys));
    }
    assert_eq!(s.witness.config(), config);
}

#[test]
fn github_s_next_keys_come_in_a_token_signed_with_a_known_one() {
    let s = setup();
    let env = &s.env;
    let old = github_keys(env);
    let next = vec![env, a_key(env, 1), old.get_unchecked(0)];
    let renew_by =
        |owner: u64, run: u64, said: &Vec<BytesN<256>>, given: &Vec<BytesN<256>>, key: u32| {
            let said: StdVec<[u8; 256]> = said.iter().map(|k| k.to_array()).collect();
            let said: StdVec<&[u8]> = said.iter().map(|k| k.as_slice()).collect();
            let job = Job::new(audience("first-print-keys:", &said)).by("a/b", owner, run);
            let token = Bytes::from_slice(env, job.token().as_bytes());
            match s.witness.try_renew(&token, &key, given) {
                Ok(run) => Ok(run.unwrap()),
                Err(e) => Err(e.unwrap()),
            }
        };
    let renew = |run, said: &_, given: &_, key| renew_by(OWNER, run, said, given, key);
    let first = s.witness.config().first_keys;
    // An organisation's machine can run other code under the workflow's name.
    let theirs = renew_by(OTHER, RUN, &next, &next, 0);
    assert_eq!(theirs, Err(Error::OtherAccount));
    assert_eq!(s.witness.config().keys, old);
    let run = renew(RUN, &next, &next, 0).unwrap();
    assert_eq!(
        env.events().all().filter_by_contract(&s.witness.address),
        [KeysRenewed {
            run: run.clone(),
            keys: next.clone()
        }
        .to_xdr(env, &s.witness.address)]
    );
    let config = s.witness.config();
    assert_eq!((config.keys, config.keys_from), (next.clone(), RUN));
    // What the contract began with stays there to see.
    assert_eq!(config.first_keys, first);

    // The key has another place in the list now. An old token, or the same one,
    // doesn't bring the old list back.
    assert_eq!(renew(RUN + 1, &old, &old, 0), Err(Error::BadSignature));
    assert_eq!(renew(RUN - 1, &old, &old, 1), Err(Error::NothingNew));
    assert_eq!(renew(RUN, &old, &old, 1), Err(Error::NothingNew));
    // Other keys than the run read, no keys, or a token for a claim.
    assert_eq!(renew(RUN + 1, &old, &next, 1), Err(Error::OtherResult));
    assert_eq!(renew(RUN + 1, &old, &vec![env], 1), Err(Error::InvalidKeys));
    let claim = [[9; 32]];
    let token = Bytes::from_slice(env, s.job(&claim).token().as_bytes());
    let refused = s.witness.try_renew(&token, &1, &old);
    assert_eq!(refused, Err(Ok(Error::OtherResult)));
    assert_eq!(s.witness.config().keys, next);

    assert_eq!(renew(RUN + 1, &old, &old, 1).unwrap().id, RUN + 1);
    assert_eq!(s.witness.config().keys, old);
}

#[test]
fn renews_its_storage_when_it_is_asked() {
    let s = setup();
    let env = &s.env;
    let claim = [s.adv()];
    s.confirm(&claim).unwrap();
    let other = s.job(&claim).by("octo-org/octo-repo", OTHER, 7).token();
    s.hand_in(&other, &claim).unwrap();
    let id = &s.witness.address;
    let [needed, others] =
        [DataKey::Needed, DataKey::Others].map(|key| key(BytesN::from_array(env, &claim[0])));
    let left = |key: &DataKey| env.storage().persistent().get_ttl(key);
    let instance = || env.storage().instance().get_ttl();
    let ask = || _ = s.answer(Policy::FirstPrint);
    check_renewal(env, || env.as_contract(id, || left(&needed)), ask);
    check_renewal(env, || env.as_contract(id, instance), ask);
    let list = || _ = s.runs("ADV");
    check_renewal(env, || env.as_contract(id, || left(&others)), list);
}
