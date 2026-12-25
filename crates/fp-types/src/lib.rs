#![no_std]
//! Types shared by the First Print contracts, the canonical claim that
//! attestors sign (SPEC §5.3, PLAN C2/C13) and the policy resolution rules
//! (SPEC §5.1, PLAN C3/C6/C8). `packages/core` mirrors the encoder and the
//! policy rules in TypeScript; `fixtures/vectors/*.json` pins both.

use soroban_sdk::{
    contractclient, contracttype, Address, Bytes, BytesN, Env, Symbol, SymbolStr, TryFromVal, Vec,
};

/// Domain-separation tag at the start of every claim (20 raw bytes).
pub const CLAIM_TAG: &[u8; 20] = b"FIRST_PRINT_CLAIM_V1";
/// Most labels a series may declare.
pub const MAX_LABELS: u32 = 8;
/// Largest decimal scale a series may declare.
pub const MAX_SCALE: u32 = 18;
/// Most attestor keys in a set.
pub const MAX_ATTESTORS: u32 = 16;
/// How many times a label may be re-proposed after being voided.
/// The first proposal has `attempt` 0, so `attempt` never exceeds this.
pub const MAX_REPROPOSALS: u32 = 3;

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Tier {
    /// The document hash is posted on Stellar mainnet by the US Commerce Department.
    GovAnchored,
    /// Only the attestors vouch for the document; the anchor is all zeros.
    AttestedOnly,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Status {
    Proposed,
    /// Stored after `resolve_dispute(keep = true)`; computed for `Proposed`
    /// once the challenge window has passed.
    Final,
    Disputed,
    Voided,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Anchor {
    pub tier: Tier,
    pub tx_hash: BytesN<32>,
    pub ledger: u32,
    pub posted_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct VintageInput {
    pub label: Symbol,
    /// Scaled integer: 4.3 % at scale 1 is 43; -13 thousand jobs at scale 0 is -13.
    pub value: i128,
    /// Official release time, unix seconds.
    pub released_at: u64,
    pub doc_sha256: BytesN<32>,
    pub anchor: Anchor,
    /// sha256 of the extractor id string, e.g. "bea-gdp-headline/1".
    pub extractor: BytesN<32>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Vintage {
    pub input: VintageInput,
    /// Number of voided records for this label when this one was proposed.
    pub attempt: u32,
    pub proposed_at: u64,
    pub finalizes_at: u64,
    pub status: Status,
    pub challenger: Option<Address>,
}

/// Everything stored for one (series, period).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PeriodState {
    /// Every record in proposal order, voided ones included.
    pub vintages: Vec<Vintage>,
    /// Labels the admin skipped because the release was cancelled.
    pub skipped: Vec<Symbol>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SeriesConfig {
    pub unit: Symbol,
    pub scale: u32,
    /// Release order, e.g. [ADV, SECOND, THIRD].
    pub labels: Vec<Symbol>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AttestorSet {
    pub keys: Vec<BytesN<32>>,
    pub threshold: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct OracleConfig {
    pub admin: Address,
    pub challenge_window: u64,
    pub bond_token: Address,
    pub bond_amount: i128,
    /// `AsOf(t)` stays `Pending` until `now >= t + as_of_grace`.
    pub as_of_grace: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Policy {
    FirstPrint,
    Label(Symbol),
    AsOf(u64),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Resolution {
    /// value, label, released_at
    Ready(i128, Symbol, u64),
    Pending,
    Unavailable,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AttestorSig {
    pub index: u32,
    pub sig: BytesN<64>,
}

/// The oracle functions other contracts call. The market uses the generated
/// `OracleClient`, so it does not depend on the oracle crate.
#[contractclient(name = "OracleClient")]
pub trait OracleInterface {
    fn resolve(env: Env, series: Symbol, period: u32, policy: Policy) -> Resolution;
    fn series(env: Env, id: Symbol) -> SeriesConfig;
}

// ---------------------------------------------------------------------------
// Status and lookups
// ---------------------------------------------------------------------------

/// A `Proposed` record becomes `Final` once `now >= finalizes_at`.
pub fn effective_status(v: &Vintage, now: u64) -> Status {
    if v.status == Status::Proposed && now >= v.finalizes_at {
        Status::Final
    } else {
        v.status
    }
}

/// Position and record of the non-voided record for `label`, if any.
/// There is at most one: proposing a label that has one fails with `LabelExists`.
pub fn live_vintage(state: &PeriodState, label: &Symbol) -> Option<(u32, Vintage)> {
    for (i, v) in state.vintages.iter().enumerate() {
        if v.status != Status::Voided && v.input.label == *label {
            return Some((i as u32, v));
        }
    }
    None
}

/// Number of voided records for `label`; this is the `attempt` of the next proposal.
pub fn voided_count(state: &PeriodState, label: &Symbol) -> u32 {
    let mut n = 0;
    for v in state.vintages.iter() {
        if v.status == Status::Voided && v.input.label == *label {
            n += 1;
        }
    }
    n
}

pub fn is_skipped(state: &PeriodState, label: &Symbol) -> bool {
    state.skipped.contains(label)
}

pub fn label_index(cfg: &SeriesConfig, label: &Symbol) -> Option<u32> {
    cfg.labels.first_index_of(label)
}

// ---------------------------------------------------------------------------
// Policy resolution (SPEC §5.1 table, PLAN C3/C6/C8)
// ---------------------------------------------------------------------------

fn resolve_label(state: &PeriodState, label: &Symbol, now: u64) -> Resolution {
    if is_skipped(state, label) {
        return Resolution::Unavailable;
    }
    match live_vintage(state, label) {
        Some((_, v)) if effective_status(&v, now) == Status::Final => {
            Resolution::Ready(v.input.value, v.input.label, v.input.released_at)
        }
        _ => Resolution::Pending,
    }
}

/// Resolves `policy` over one period. The caller has already checked that a
/// `Label(l)` policy names a label of the series.
///
/// * `FirstPrint` is `Label(first non-skipped label)`. A voided first print
///   is `Pending`, never the next label. Every label skipped: `Unavailable`.
/// * `Label(l)`: `Ready` when the non-voided record for `l` is final,
///   `Unavailable` when `l` was skipped, otherwise `Pending`.
/// * `AsOf(t)`: `Pending` until `now >= t + as_of_grace`. Then `Ready` with the
///   latest non-voided record released at or before `t` when every such
///   record is final; `Pending` if any is proposed or disputed or none
///   exists, unless every label was skipped (`Unavailable`).
///
/// A `Ready` answer to `FirstPrint` or `Label` never changes. One to `AsOf(t)`
/// does when a version released by `t` is proposed after the grace period, so a
/// caller should store the first `Ready` answer.
pub fn resolve_policy(
    cfg: &SeriesConfig,
    state: &PeriodState,
    policy: &Policy,
    now: u64,
    as_of_grace: u64,
) -> Resolution {
    match policy {
        Policy::Label(label) => resolve_label(state, label, now),
        Policy::FirstPrint => {
            for label in cfg.labels.iter() {
                if !is_skipped(state, &label) {
                    return resolve_label(state, &label, now);
                }
            }
            Resolution::Unavailable
        }
        Policy::AsOf(t) => {
            if now < t.saturating_add(as_of_grace) {
                return Resolution::Pending;
            }
            let mut latest: Option<Vintage> = None;
            for v in state.vintages.iter() {
                if v.status == Status::Voided || v.input.released_at > *t {
                    continue;
                }
                if effective_status(&v, now) != Status::Final {
                    return Resolution::Pending;
                }
                let newer = match &latest {
                    Some(l) => v.input.released_at > l.input.released_at,
                    None => true,
                };
                if newer {
                    latest = Some(v);
                }
            }
            match latest {
                Some(v) => Resolution::Ready(v.input.value, v.input.label, v.input.released_at),
                None if cfg.labels.iter().all(|l| is_skipped(state, &l)) => Resolution::Unavailable,
                None => Resolution::Pending,
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Canonical claim (SPEC §5.3, PLAN C2/C13)
// ---------------------------------------------------------------------------

/// A Symbol's ASCII characters.
pub fn symbol_ascii(env: &Env, s: &Symbol) -> SymbolStr {
    SymbolStr::try_from_val(env, &s.to_symbol_val()).unwrap()
}

/// An address as its 56 strkey characters ("C…" for contracts).
pub fn address_strkey(addr: &Address) -> [u8; 56] {
    let s = addr.to_string();
    let mut buf = [0u8; 56];
    s.copy_into_slice(&mut buf);
    buf
}

fn push_short(out: &mut Bytes, s: &[u8]) {
    out.push_back(s.len() as u8);
    out.extend_from_slice(s);
}

/// The bytes attestors sign (through `claim_message`). Integers are big-endian.
///
/// ```text
/// "FIRST_PRINT_CLAIM_V1" (20 raw bytes) ‖ network_id (32) ‖ oracle strkey (56 ASCII)
/// ‖ u8 len ‖ series ‖ period u32 ‖ u8 len ‖ label ‖ attempt u32 ‖ value i128
/// ‖ released_at u64 ‖ doc_sha256 (32) ‖ tier u8 (0 gov, 1 attested) ‖ anchor tx (32)
/// ‖ anchor ledger u32 ‖ anchor posted_at u64 ‖ extractor (32)
/// ```
pub fn canonical_claim(
    env: &Env,
    network_id: &BytesN<32>,
    oracle: &Address,
    series: &Symbol,
    period: u32,
    attempt: u32,
    v: &VintageInput,
) -> Bytes {
    let mut b = Bytes::from_slice(env, CLAIM_TAG);
    b.append(&network_id.clone().into());
    b.extend_from_slice(&address_strkey(oracle));
    push_short(&mut b, symbol_ascii(env, series).as_ref());
    b.extend_from_slice(&period.to_be_bytes());
    push_short(&mut b, symbol_ascii(env, &v.label).as_ref());
    b.extend_from_slice(&attempt.to_be_bytes());
    b.extend_from_slice(&v.value.to_be_bytes());
    b.extend_from_slice(&v.released_at.to_be_bytes());
    b.append(&v.doc_sha256.clone().into());
    b.push_back(match v.anchor.tier {
        Tier::GovAnchored => 0,
        Tier::AttestedOnly => 1,
    });
    b.append(&v.anchor.tx_hash.clone().into());
    b.extend_from_slice(&v.anchor.ledger.to_be_bytes());
    b.extend_from_slice(&v.anchor.posted_at.to_be_bytes());
    b.append(&v.extractor.clone().into());
    b
}

/// message = sha256(claim); attestors sign these 32 bytes with Ed25519.
pub fn claim_message(env: &Env, claim: &Bytes) -> BytesN<32> {
    env.crypto().sha256(claim).into()
}
