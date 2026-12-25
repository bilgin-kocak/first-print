//! Golden vectors (SPEC §5.3, §6.1).
//!
//! * `fixtures/vectors/claims.json`: canonical claim bytes, message hash and
//!   Ed25519 signatures from the deterministic keys of `fp_testkit::test_key`.
//! * `fixtures/vectors/policy.json`: `fp_types::resolve_policy` results over
//!   hand-written and generated period states. A hand-written case has its
//!   answer beside it, and the generated ones are checked with the model in
//!   `fp_testkit`, so a wrong rule can't get into the file.
//!
//! `cargo test` fails if a committed file differs from what the code produces.
//! Regenerate with `FP_WRITE_VECTORS=1 cargo test -p fp-oracle vectors`.
//! `packages/core` reproduces both files byte for byte in TypeScript.
extern crate std;

use std::{
    format,
    string::{String, ToString},
    vec::Vec as StdVec,
};

use super::*;
use ed25519_dalek::Signer;
use fp_testkit::{model, network_id, test_key, SigningKey, TESTNET};
use fp_types::{claim_message, Anchor};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    String as SorobanString,
};

const PUBNET: &str = "Public Global Stellar Network ; September 2015";
const STANDALONE: &str = "Standalone Network ; February 2017";
/// StrKey(contract, sha256("first-print golden vector oracle")).
pub const VECTOR_ORACLE: &str = "CBF7B2LPLLVNHWCME4U2ZWRVAKH6W4SSFDTKVLHXTZYNNZ3CEIFH3LET";
const KEY_COUNT: u32 = 3;

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn unhex<const N: usize>(s: &str) -> [u8; N] {
    assert_eq!(s.len(), 2 * N, "hex length");
    let mut out = [0u8; N];
    for (i, o) in out.iter_mut().enumerate() {
        *o = u8::from_str_radix(&s[2 * i..2 * i + 2], 16).unwrap();
    }
    out
}

fn sha256(bytes: &[u8]) -> [u8; 32] {
    Sha256::digest(bytes).into()
}

fn vectors_path(name: &str) -> std::path::PathBuf {
    std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../fixtures/vectors")
        .join(name)
}

/// Writes the file when FP_WRITE_VECTORS is set, else requires it to match.
fn check_or_write(name: &str, json: &str) {
    let path = vectors_path(name);
    if std::env::var_os("FP_WRITE_VECTORS").is_some() {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, json).unwrap();
        return;
    }
    let committed = std::fs::read_to_string(&path)
        .unwrap_or_else(|e| panic!("{}: {e}; run FP_WRITE_VECTORS=1 cargo test", path.display()));
    assert!(
        committed == json,
        "{} is stale; run FP_WRITE_VECTORS=1 cargo test -p fp-oracle vectors",
        path.display()
    );
}

// ---------------------------------------------------------------------------
// Claims
// ---------------------------------------------------------------------------

#[derive(Serialize, Deserialize, Debug, PartialEq)]
struct ClaimFile {
    description: String,
    key_rule: String,
    keys: StdVec<KeyEntry>,
    cases: StdVec<ClaimCase>,
}

#[derive(Serialize, Deserialize, Debug, PartialEq)]
struct KeyEntry {
    index: u32,
    seed_hex: String,
    public_key_hex: String,
}

#[derive(Serialize, Deserialize, Debug, PartialEq)]
struct ClaimCase {
    name: String,
    note: String,
    network_passphrase: String,
    network_id_hex: String,
    oracle: String,
    series: String,
    period: u32,
    label: String,
    attempt: u32,
    value: String,
    released_at: String,
    doc_sha256_hex: String,
    tier: String,
    anchor_tx_hex: String,
    anchor_ledger: u32,
    anchor_posted_at: String,
    extractor_id: String,
    extractor_hex: String,
    claim_hex: String,
    message_hex: String,
    signatures: StdVec<SigEntry>,
}

#[derive(Serialize, Deserialize, Debug, PartialEq)]
struct SigEntry {
    index: u32,
    sig_hex: String,
}

struct Spec {
    name: &'static str,
    note: &'static str,
    passphrase: &'static str,
    series: &'static str,
    period: u32,
    label: &'static str,
    attempt: u32,
    value: i128,
    released_at: u64,
    doc: [u8; 32],
    tier: Tier,
    anchor_tx: [u8; 32],
    anchor_ledger: u32,
    anchor_posted_at: u64,
    extractor_id: &'static str,
}

fn specs() -> StdVec<Spec> {
    std::vec![
        real_case(
            "gdp-2026q3-adv",
            "Real data from fixtures/bea/index.json: BEA Q3 2026 advance estimate; doc_sha256 equals the memo of the Commerce posting anchor_tx",
            "gdp3q26-adv.pdf",
            "ADV",
        ),
        real_case(
            "gdp-2026q3-second",
            "Real data from fixtures/bea/index.json: BEA Q3 2026 second estimate; doc_sha256 equals the memo of the Commerce posting anchor_tx",
            "gdp3q26-2nd.pdf",
            "SECOND",
        ),
        Spec {
            name: "negative-value-attested",
            note: "Synthetic: negative value with the all-zero attested-only anchor",
            passphrase: TESTNET,
            series: "US_REAL_GDP_SAAR",
            period: 20251,
            label: "ADV",
            attempt: 0,
            value: -3,
            released_at: 1_746_016_200,
            doc: sha256(b"synthetic document: negative value"),
            tier: Tier::AttestedOnly,
            anchor_tx: [0; 32],
            anchor_ledger: 0,
            anchor_posted_at: 0,
            extractor_id: "bea-gdp-headline/1",
        },
        Spec {
            name: "monthly-reproposal",
            note: "Synthetic: monthly period YYYYMM, scale-0 value, attempt 1 after a void",
            passphrase: TESTNET,
            series: "US_PAYEMS_CHG",
            period: 202506,
            label: "REV2",
            attempt: 1,
            value: -13,
            released_at: 1_756_470_600,
            doc: sha256(b"synthetic document: monthly reproposal"),
            tier: Tier::AttestedOnly,
            anchor_tx: [0; 32],
            anchor_ledger: 0,
            anchor_posted_at: 0,
            extractor_id: "synthetic-extractor/1",
        },
        Spec {
            name: "extremes-standalone",
            note: "Synthetic: 32-character symbols, i128::MIN, maximum u32/u64 fields, standalone network",
            passphrase: STANDALONE,
            series: "ABCDEFGHIJKLMNOPQRSTUVWXYZ_01234",
            period: u32::MAX,
            label: "abcdefghijklmnopqrstuvwxyz_56789",
            attempt: 3,
            value: i128::MIN,
            released_at: u64::MAX,
            doc: [0xff; 32],
            tier: Tier::GovAnchored,
            anchor_tx: [0x80; 32],
            anchor_ledger: u32::MAX,
            anchor_posted_at: u64::MAX,
            extractor_id: "x",
        },
        Spec {
            name: "max-value-pubnet",
            note: "Synthetic: i128::MAX on the public network, one-character symbols",
            passphrase: PUBNET,
            series: "S",
            period: 0,
            label: "L",
            attempt: 0,
            value: i128::MAX,
            released_at: 1,
            doc: [0x01; 32],
            tier: Tier::GovAnchored,
            anchor_tx: [0x02; 32],
            anchor_ledger: 1,
            anchor_posted_at: 1,
            extractor_id: "bea-gdp-headline/1",
        },
    ]
}

/// Days since 1970-01-01 for a proleptic Gregorian date (Howard Hinnant's algorithm).
fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// "YYYY-MM-DDTHH:MM:SSZ" to unix seconds.
fn iso_to_unix(s: &str) -> u64 {
    assert!(s.len() == 20 && s.ends_with('Z'), "timestamp {s}");
    let n = |a: usize, b: usize| s[a..b].parse::<i64>().unwrap();
    let days = days_from_civil(n(0, 4), n(5, 7), n(8, 10));
    (days * 86_400 + n(11, 13) * 3_600 + n(14, 16) * 60 + n(17, 19)) as u64
}

/// A GDP vintage taken from the committed BEA fixture index, so that the
/// vector uses the same hashes, values and times as the fixtures.
fn real_case(name: &'static str, note: &'static str, file: &str, label: &'static str) -> Spec {
    let path =
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/bea/index.json");
    let index: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    let e = index["entries"]
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["file"] == file)
        .unwrap_or_else(|| panic!("{file} not in index.json"));
    let x = &e["extraction"];
    let p = &e["posting"];
    assert_eq!(e["memo_match"], true, "{file}");
    assert_eq!(x["label"], label, "{file}");
    assert_eq!(p["memo_hex"], e["sha256"], "{file}");
    Spec {
        name,
        note,
        passphrase: TESTNET,
        series: "US_REAL_GDP_SAAR",
        period: x["period"].as_u64().unwrap() as u32,
        label,
        attempt: 0,
        value: x["value"].as_str().unwrap().parse().unwrap(),
        released_at: x["released_at_unix"].as_u64().unwrap(),
        doc: unhex(e["sha256"].as_str().unwrap()),
        tier: Tier::GovAnchored,
        anchor_tx: unhex(p["tx_hash"].as_str().unwrap()),
        anchor_ledger: p["ledger"].as_u64().unwrap() as u32,
        anchor_posted_at: iso_to_unix(p["posted_at"].as_str().unwrap()),
        extractor_id: "bea-gdp-headline/1",
    }
}

#[test]
fn iso_to_unix_matches_known_times() {
    assert_eq!(iso_to_unix("1970-01-01T00:00:00Z"), 0);
    assert_eq!(iso_to_unix("2026-10-29T15:51:03Z"), 1_793_289_063);
    assert_eq!(iso_to_unix("2024-02-29T12:00:00Z"), 1_709_208_000);
}

fn input_of(env: &Env, s: &Spec) -> VintageInput {
    VintageInput {
        label: Symbol::new(env, s.label),
        value: s.value,
        released_at: s.released_at,
        doc_sha256: BytesN::from_array(env, &s.doc),
        anchor: Anchor {
            tier: s.tier,
            tx_hash: BytesN::from_array(env, &s.anchor_tx),
            ledger: s.anchor_ledger,
            posted_at: s.anchor_posted_at,
        },
        extractor: BytesN::from_array(env, &sha256(s.extractor_id.as_bytes())),
    }
}

fn build_claims() -> ClaimFile {
    let env = Env::default();
    let oracle = Address::from_string(&SorobanString::from_str(&env, VECTOR_ORACLE));
    let keys: StdVec<SigningKey> = (0..KEY_COUNT).map(test_key).collect();
    let cases = specs()
        .iter()
        .map(|s| {
            let nid = network_id(s.passphrase);
            let v = input_of(&env, s);
            let claim = canonical_claim(
                &env,
                &BytesN::from_array(&env, &nid),
                &oracle,
                &Symbol::new(&env, s.series),
                s.period,
                s.attempt,
                &v,
            );
            let claim_bytes: StdVec<u8> = claim.iter().collect();
            let message = claim_message(&env, &claim).to_array();
            assert_eq!(message, sha256(&claim_bytes));
            ClaimCase {
                name: s.name.into(),
                note: s.note.into(),
                network_passphrase: s.passphrase.into(),
                network_id_hex: hex(&nid),
                oracle: VECTOR_ORACLE.into(),
                series: s.series.into(),
                period: s.period,
                label: s.label.into(),
                attempt: s.attempt,
                value: s.value.to_string(),
                released_at: s.released_at.to_string(),
                doc_sha256_hex: hex(&s.doc),
                tier: format!("{:?}", s.tier),
                anchor_tx_hex: hex(&s.anchor_tx),
                anchor_ledger: s.anchor_ledger,
                anchor_posted_at: s.anchor_posted_at.to_string(),
                extractor_id: s.extractor_id.into(),
                extractor_hex: hex(&sha256(s.extractor_id.as_bytes())),
                claim_hex: hex(&claim_bytes),
                message_hex: hex(&message),
                signatures: keys
                    .iter()
                    .enumerate()
                    .map(|(i, k)| SigEntry {
                        index: i as u32,
                        sig_hex: hex(&k.sign(&message).to_bytes()),
                    })
                    .collect(),
            }
        })
        .collect();
    ClaimFile {
        description: "Canonical claim golden vectors (SPEC §5.3, PLAN C2/C13). claim = tag(20) ‖ network_id(32) ‖ oracle strkey(56) ‖ u8 len ‖ series ‖ period u32 ‖ u8 len ‖ label ‖ attempt u32 ‖ value i128 ‖ released_at u64 ‖ doc_sha256(32) ‖ tier u8 ‖ anchor_tx(32) ‖ anchor_ledger u32 ‖ anchor_posted_at u64 ‖ extractor(32), big-endian; message = sha256(claim); signature = Ed25519(message). Generated by contracts/oracle/src/vectors.rs.".into(),
        key_rule: "TEST ONLY, public: seed_i = sha256(\"first-print test attestor {i}\"), Ed25519 per RFC 8032".into(),
        keys: keys
            .iter()
            .enumerate()
            .map(|(i, k)| KeyEntry {
                index: i as u32,
                seed_hex: hex(&k.to_bytes()),
                public_key_hex: hex(&k.verifying_key().to_bytes()),
            })
            .collect(),
        cases,
    }
}

#[test]
fn claim_vectors_match_committed_file() {
    let json = serde_json::to_string_pretty(&build_claims()).unwrap() + "\n";
    check_or_write("claims.json", &json);
}

/// The contract accepts the committed real-data vectors as they are: same
/// address, same network, signatures read back from the JSON file.
#[test]
fn contract_accepts_committed_vectors() {
    let file: ClaimFile =
        serde_json::from_str(&std::fs::read_to_string(vectors_path("claims.json")).unwrap())
            .unwrap();
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_network_id(network_id(TESTNET));
    env.ledger().set_timestamp(1_796_000_000);
    let admin = Address::generate(&env);
    let mut pk = Vec::new(&env);
    for k in &file.keys {
        pk.push_back(BytesN::from_array(&env, &unhex::<32>(&k.public_key_hex)));
    }
    let oracle = Address::from_string(&SorobanString::from_str(&env, VECTOR_ORACLE));
    let token = Address::generate(&env);
    env.register_at(
        &oracle,
        Oracle,
        (admin, pk, 2u32, 3_600u64, token, 0i128, 0u64),
    );
    let client = OracleClient::new(&env, &oracle);
    let series = Symbol::new(&env, "US_REAL_GDP_SAAR");
    client.register_series(
        &series,
        &Symbol::new(&env, "pct"),
        &1,
        &soroban_sdk::vec![
            &env,
            Symbol::new(&env, "ADV"),
            Symbol::new(&env, "SECOND"),
            Symbol::new(&env, "THIRD")
        ],
    );
    let specs = specs();
    for name in ["gdp-2026q3-adv", "gdp-2026q3-second"] {
        let case = file.cases.iter().find(|c| c.name == name).unwrap();
        let spec = specs.iter().find(|s| s.name == name).unwrap();
        let mut sigs = Vec::new(&env);
        for s in case.signatures.iter().filter(|s| s.index != 1) {
            sigs.push_back(AttestorSig {
                index: s.index,
                sig: BytesN::from_array(&env, &unhex::<64>(&s.sig_hex)),
            });
        }
        client.propose(&series, &case.period, &input_of(&env, spec), &sigs);
    }
    assert_eq!(client.vintages(&series, &20263).len(), 2);
}

// ---------------------------------------------------------------------------
// Policy
// ---------------------------------------------------------------------------

#[derive(Serialize, Deserialize, Debug, PartialEq)]
struct PolicyFile {
    description: String,
    cases: StdVec<PolicyCase>,
}

#[derive(Serialize, Deserialize, Debug, PartialEq)]
struct PolicyCase {
    name: String,
    labels: StdVec<String>,
    skipped: StdVec<String>,
    vintages: StdVec<PolicyVintage>,
    policy: PolicyJson,
    now: String,
    as_of_grace: String,
    expected: ResolutionJson,
}

#[derive(Serialize, Deserialize, Debug, PartialEq, Clone)]
struct PolicyVintage {
    label: String,
    value: String,
    released_at: String,
    finalizes_at: String,
    status: String,
}

#[derive(Serialize, Deserialize, Debug, PartialEq, Clone)]
#[serde(tag = "kind")]
enum PolicyJson {
    FirstPrint,
    Label { label: String },
    AsOf { t: String },
}

#[derive(Serialize, Deserialize, Debug, PartialEq, Clone)]
#[serde(tag = "kind")]
enum ResolutionJson {
    Ready {
        value: String,
        label: String,
        released_at: String,
    },
    Pending,
    Unavailable,
}

/// xorshift64*: deterministic case generation without a dependency.
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        self.0.wrapping_mul(0x2545_f491_4f6c_dd1d)
    }
    fn below(&mut self, n: u64) -> u64 {
        self.next() % n
    }
}

fn status_name(s: Status) -> String {
    format!("{s:?}")
}

fn status_of(name: &str) -> Status {
    match name {
        "Proposed" => Status::Proposed,
        "Final" => Status::Final,
        "Disputed" => Status::Disputed,
        "Voided" => Status::Voided,
        other => panic!("status {other}"),
    }
}

struct RawCase {
    name: String,
    labels: StdVec<&'static str>,
    skipped: StdVec<&'static str>,
    vintages: StdVec<PolicyVintage>,
    policy: PolicyJson,
    now: u64,
    grace: u64,
    /// The answer worked out by hand, or None to ask the model.
    expected: Option<ResolutionJson>,
}

fn pv(
    label: &str,
    value: i128,
    released_at: u64,
    finalizes_at: u64,
    status: Status,
) -> PolicyVintage {
    PolicyVintage {
        label: label.into(),
        value: value.to_string(),
        released_at: released_at.to_string(),
        finalizes_at: finalizes_at.to_string(),
        status: status_name(status),
    }
}

fn hand_cases() -> StdVec<RawCase> {
    use Status::*;
    let gdp = std::vec!["ADV", "SECOND", "THIRD"];
    let fp = PolicyJson::FirstPrint;
    let lbl = |l: &str| PolicyJson::Label { label: l.into() };
    let as_of = |t: u64| PolicyJson::AsOf { t: t.to_string() };
    let case = |name: &str,
                skipped: StdVec<&'static str>,
                vintages: StdVec<PolicyVintage>,
                policy: PolicyJson,
                now: u64,
                expected: ResolutionJson| RawCase {
        name: name.into(),
        labels: gdp.clone(),
        skipped,
        vintages,
        policy,
        now,
        grace: 100,
        expected: Some(expected),
    };
    let adv = |st: Status| pv("ADV", 34, 1_000, 2_000, st);
    let second = |st: Status| pv("SECOND", 43, 3_000, 4_000, st);
    let ready = |value: i128, label: &str, released_at: u64| ResolutionJson::Ready {
        value: value.to_string(),
        label: label.into(),
        released_at: released_at.to_string(),
    };
    let pending = ResolutionJson::Pending;
    let unavailable = ResolutionJson::Unavailable;
    std::vec![
        case(
            "empty first print",
            std::vec![],
            std::vec![],
            fp.clone(),
            5_000,
            pending.clone()
        ),
        case(
            "first print proposed",
            std::vec![],
            std::vec![adv(Proposed)],
            fp.clone(),
            1_999,
            pending.clone()
        ),
        case(
            "first print final by time",
            std::vec![],
            std::vec![adv(Proposed)],
            fp.clone(),
            2_000,
            ready(34, "ADV", 1_000)
        ),
        case(
            "first print stored final",
            std::vec![],
            std::vec![adv(Final)],
            fp.clone(),
            1_500,
            ready(34, "ADV", 1_000)
        ),
        case(
            "first print disputed",
            std::vec![],
            std::vec![adv(Disputed), second(Proposed)],
            fp.clone(),
            9_000,
            pending.clone()
        ),
        case(
            "voided first print stays pending",
            std::vec![],
            std::vec![adv(Voided), second(Proposed)],
            fp.clone(),
            9_000,
            pending.clone()
        ),
        case(
            "reproposed first print",
            std::vec![],
            std::vec![adv(Voided), pv("ADV", 35, 1_100, 6_000, Proposed)],
            fp.clone(),
            6_000,
            ready(35, "ADV", 1_100)
        ),
        case(
            "first print skips skipped label",
            std::vec!["ADV"],
            std::vec![second(Proposed)],
            fp.clone(),
            4_000,
            ready(43, "SECOND", 3_000)
        ),
        case(
            "all skipped",
            std::vec!["ADV", "SECOND", "THIRD"],
            std::vec![],
            fp.clone(),
            4_000,
            unavailable.clone()
        ),
        case(
            "label skipped",
            std::vec!["ADV"],
            std::vec![],
            lbl("ADV"),
            4_000,
            unavailable.clone()
        ),
        case(
            "label final",
            std::vec![],
            std::vec![adv(Final), second(Proposed)],
            lbl("SECOND"),
            4_000,
            ready(43, "SECOND", 3_000)
        ),
        case(
            "label missing",
            std::vec![],
            std::vec![adv(Final)],
            lbl("THIRD"),
            9_000,
            pending.clone()
        ),
        case(
            "as-of before grace",
            std::vec![],
            std::vec![adv(Final)],
            as_of(1_500),
            1_599,
            pending.clone()
        ),
        case(
            "as-of after grace",
            std::vec![],
            std::vec![adv(Final)],
            as_of(1_500),
            1_600,
            ready(34, "ADV", 1_000)
        ),
        case(
            "as-of latest final",
            std::vec![],
            std::vec![adv(Final), second(Proposed)],
            as_of(3_000),
            4_000,
            ready(43, "SECOND", 3_000)
        ),
        case(
            "as-of included proposed",
            std::vec![],
            std::vec![adv(Final), second(Proposed)],
            as_of(3_000),
            3_999,
            pending.clone()
        ),
        case(
            "as-of excludes later",
            std::vec![],
            std::vec![adv(Final), second(Disputed)],
            as_of(2_999),
            4_000,
            ready(34, "ADV", 1_000)
        ),
        case(
            "as-of ignores voided",
            std::vec![],
            std::vec![adv(Final), second(Voided)],
            as_of(3_000),
            4_000,
            ready(34, "ADV", 1_000)
        ),
        // SECOND was recorded while ADV was disputed. ADV was then voided and
        // recorded again.
        case(
            "as-of takes the latest release, not the latest record",
            std::vec![],
            std::vec![
                adv(Voided),
                second(Proposed),
                pv("ADV", 35, 1_100, 6_000, Proposed)
            ],
            as_of(3_000),
            6_000,
            ready(43, "SECOND", 3_000)
        ),
        case(
            "as-of none released",
            std::vec![],
            std::vec![adv(Final)],
            as_of(999),
            9_000,
            pending
        ),
        case(
            "as-of all skipped",
            std::vec!["ADV", "SECOND", "THIRD"],
            std::vec![],
            as_of(999),
            9_000,
            unavailable
        ),
        case(
            "as-of grace saturates",
            std::vec![],
            std::vec![adv(Final)],
            as_of(u64::MAX - 10),
            u64::MAX,
            ready(34, "ADV", 1_000)
        ),
    ]
}

/// Random states that respect the contract's invariants: at most one
/// non-voided record per label, no record for a skipped label, release times
/// increasing with the label index.
fn generated_cases(n: usize) -> StdVec<RawCase> {
    let mut rng = Rng(0x5eed_f1a5_7091_7000);
    let all_labels = [
        std::vec!["ADV", "SECOND", "THIRD"],
        std::vec!["FIRST", "REV1", "REV2", "BENCH"],
        std::vec!["ONLY"],
    ];
    let mut out = StdVec::new();
    for i in 0..n {
        let labels = all_labels[rng.below(3) as usize].clone();
        let mut skipped = StdVec::new();
        let mut vintages = StdVec::new();
        for (j, l) in labels.iter().enumerate() {
            let base = 1_000 * (j as u64 + 1);
            match rng.below(6) {
                0 => skipped.push(*l),
                1 => {}
                _ => {
                    for k in 0..rng.below(3) {
                        let r = base + rng.below(500);
                        vintages.push(pv(
                            l,
                            rng.below(200) as i128 - 100,
                            r,
                            r + 50 + k,
                            Status::Voided,
                        ));
                    }
                    if rng.below(4) != 0 {
                        let r = base + rng.below(500);
                        let st = [
                            Status::Proposed,
                            Status::Proposed,
                            Status::Disputed,
                            Status::Final,
                        ][rng.below(4) as usize];
                        vintages.push(pv(
                            l,
                            rng.below(200) as i128 - 100,
                            r,
                            r + 200 + rng.below(800),
                            st,
                        ));
                    }
                }
            }
        }
        let policy = match rng.below(3) {
            0 => PolicyJson::FirstPrint,
            1 => PolicyJson::Label {
                label: labels[rng.below(labels.len() as u64) as usize].into(),
            },
            _ => PolicyJson::AsOf {
                t: (rng.below(5_500)).to_string(),
            },
        };
        out.push(RawCase {
            name: format!("generated {i}"),
            labels,
            skipped,
            vintages,
            policy,
            now: rng.below(6_000),
            grace: [0, 100, 1_000][rng.below(3) as usize],
            expected: None,
        });
    }
    out
}

/// What the code answers, which has to be what the case expects.
fn evaluate(env: &Env, c: &RawCase) -> ResolutionJson {
    let sym = |s: &str| Symbol::new(env, s);
    let mut labels = Vec::new(env);
    for l in &c.labels {
        labels.push_back(sym(l));
    }
    let cfg = SeriesConfig {
        unit: sym("u"),
        scale: 0,
        labels,
    };
    let mut state = PeriodState {
        vintages: Vec::new(env),
        skipped: Vec::new(env),
    };
    for l in &c.skipped {
        state.skipped.push_back(sym(l));
    }
    for v in &c.vintages {
        let released_at: u64 = v.released_at.parse().unwrap();
        state.vintages.push_back(Vintage {
            input: VintageInput {
                label: sym(&v.label),
                value: v.value.parse().unwrap(),
                released_at,
                doc_sha256: BytesN::from_array(env, &[0; 32]),
                anchor: Anchor {
                    tier: Tier::AttestedOnly,
                    tx_hash: BytesN::from_array(env, &[0; 32]),
                    ledger: 0,
                    posted_at: 0,
                },
                extractor: BytesN::from_array(env, &[0; 32]),
            },
            attempt: 0,
            proposed_at: 0,
            finalizes_at: v.finalizes_at.parse().unwrap(),
            status: status_of(&v.status),
            challenger: None,
        });
    }
    let policy = match &c.policy {
        PolicyJson::FirstPrint => Policy::FirstPrint,
        PolicyJson::Label { label } => Policy::Label(sym(label)),
        PolicyJson::AsOf { t } => Policy::AsOf(t.parse().unwrap()),
    };
    let json = |r: Resolution| match r {
        Resolution::Ready(value, label, released_at) => ResolutionJson::Ready {
            value: value.to_string(),
            label: {
                let s = fp_types::symbol_ascii(env, &label);
                let b: &[u8] = s.as_ref();
                String::from_utf8(b.to_vec()).unwrap()
            },
            released_at: released_at.to_string(),
        },
        Resolution::Pending => ResolutionJson::Pending,
        Resolution::Unavailable => ResolutionJson::Unavailable,
    };
    let modelled = || json(model::resolve(&cfg.labels, &state, &policy, c.now, c.grace));
    let expected = c.expected.clone().unwrap_or_else(modelled);
    let got = json(resolve_policy(&cfg, &state, &policy, c.now, c.grace));
    assert_eq!(got, expected, "{}", c.name);
    got
}

fn build_policy() -> PolicyFile {
    let env = Env::default();
    let cases = hand_cases()
        .into_iter()
        .chain(generated_cases(400))
        .map(|c| PolicyCase {
            expected: evaluate(&env, &c),
            name: c.name,
            labels: c.labels.iter().map(|s| String::from(*s)).collect(),
            skipped: c.skipped.iter().map(|s| String::from(*s)).collect(),
            vintages: c.vintages,
            policy: c.policy,
            now: c.now.to_string(),
            as_of_grace: c.grace.to_string(),
        })
        .collect();
    PolicyFile {
        description: "Policy resolution vectors: fp_types::resolve_policy over hand-written and generated period states (SPEC §5.1, PLAN C3/C6/C8). `status` is the stored status; Proposed becomes Final once now >= finalizes_at. Generated by contracts/oracle/src/vectors.rs.".into(),
        cases,
    }
}

#[test]
fn policy_vectors_match_committed_file() {
    let file = build_policy();
    // The generated set must exercise every outcome.
    for kind in ["Ready", "Pending", "Unavailable"] {
        assert!(
            file.cases
                .iter()
                .any(|c| format!("{:?}", c.expected).starts_with(kind)),
            "no {kind} case"
        );
    }
    let json = serde_json::to_string_pretty(&file).unwrap() + "\n";
    check_or_write("policy.json", &json);
}
