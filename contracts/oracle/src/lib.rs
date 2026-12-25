#![no_std]
// The constructor takes the SPEC's six configuration values, `as_of_grace` from
// PLAN C8, and `env`.
#![allow(clippy::too_many_arguments)]
//! First Print oracle (SPEC §5.1 with PLAN §3 clarifications C1–C11).
//!
//! Stores every published version ("vintage") of an official statistic per
//! (series, period). Anyone may propose a vintage that carries enough attestor
//! signatures over the canonical claim; it becomes final once its challenge
//! window passes without a bonded challenge. Nothing is ever updated in place
//! or deleted: a revision is a new vintage.
//!
//! Some contract functions have `//` comments. A `///` one would become part of
//! the wasm, and this source has to build the deployed one.

use fp_types::{
    canonical_claim, claim_message, effective_status, is_skipped, label_index, live_vintage,
    resolve_policy, voided_count, AttestorSet, AttestorSig, OracleConfig, PeriodState, Policy,
    Resolution, SeriesConfig, Status, Tier, Vintage, VintageInput, MAX_ATTESTORS, MAX_LABELS,
    MAX_REPROPOSALS, MAX_SCALE,
};
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, Bytes,
    BytesN, Env, Symbol, Vec,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    SeriesUnknown = 1,
    LabelNotAllowed = 2,
    LabelOutOfOrder = 3,
    LabelExists = 4,
    ReleaseNotMonotonic = 5,
    ReleaseInFuture = 6,
    AnchorBeforeRelease = 7,
    DuplicateDocHash = 8,
    ThresholdNotMet = 9,
    DuplicateSigner = 10,
    ChallengeWindowClosed = 11,
    NotDisputed = 12,
    AlreadyFinal = 13,
    UnknownAttestor = 14,
    InvalidConfig = 15,
    LabelSkipped = 16,
    SeriesExists = 17,
    InvalidSeries = 18,
    VintageNotFound = 19,
    AlreadyDisputed = 20,
    InvalidAnchor = 21,
    TooManyAttempts = 22,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Config,
    Attestors,
    Series(Symbol),
    Period(Symbol, u32),
}

/// Ledgers per day at about 5 s per ledger.
pub const DAY_LEDGERS: u32 = 17_280;
/// Entries whose TTL falls below this are extended (PLAN C11).
pub const TTL_THRESHOLD: u32 = 30 * DAY_LEDGERS;
/// Entries are extended to this many ledgers, about 120 days (PLAN C11).
pub const TTL_EXTEND_TO: u32 = 120 * DAY_LEDGERS;

// ---------------------------------------------------------------------------
// Events. The topic is the snake_case struct name, then series, period, label.
// ---------------------------------------------------------------------------

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SeriesRegistered {
    #[topic]
    pub series: Symbol,
    pub unit: Symbol,
    pub scale: u32,
    pub labels: Vec<Symbol>,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Proposed {
    #[topic]
    pub series: Symbol,
    #[topic]
    pub period: u32,
    #[topic]
    pub label: Symbol,
    pub attempt: u32,
    pub value: i128,
    pub released_at: u64,
    pub doc_sha256: BytesN<32>,
    pub tier: Tier,
    pub anchor_tx: BytesN<32>,
    pub finalizes_at: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Skipped {
    #[topic]
    pub series: Symbol,
    #[topic]
    pub period: u32,
    #[topic]
    pub label: Symbol,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Challenged {
    #[topic]
    pub series: Symbol,
    #[topic]
    pub period: u32,
    #[topic]
    pub label: Symbol,
    pub challenger: Address,
    pub reason: BytesN<32>,
    pub bond: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DisputeResolved {
    #[topic]
    pub series: Symbol,
    #[topic]
    pub period: u32,
    #[topic]
    pub label: Symbol,
    pub keep: bool,
    pub bond_to: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AttestorsSet {
    pub keys: Vec<BytesN<32>>,
    pub threshold: u32,
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

fn ensure(ok: bool, e: Error) -> Result<(), Error> {
    if ok {
        Ok(())
    } else {
        Err(e)
    }
}

fn bump_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

// Neither `unwrap` can fail. The constructor stores both entries or fails as a
// whole, and nothing removes them.
fn load_config(env: &Env) -> OracleConfig {
    env.storage().instance().get(&DataKey::Config).unwrap()
}

fn attestor_set(env: &Env) -> AttestorSet {
    env.storage().instance().get(&DataKey::Attestors).unwrap()
}

/// Loads the config and requires the stored admin's authorization (PLAN C5).
fn require_admin(env: &Env) -> OracleConfig {
    let cfg = load_config(env);
    cfg.admin.require_auth();
    cfg
}

/// PLAN C4: 1 <= threshold <= len <= 16, no repeated key.
fn check_attestors(keys: &Vec<BytesN<32>>, threshold: u32) -> Result<(), Error> {
    let n = keys.len();
    ensure(
        threshold >= 1 && threshold <= n && n <= MAX_ATTESTORS,
        Error::InvalidConfig,
    )?;
    for (i, k) in keys.iter().enumerate() {
        ensure(
            keys.first_index_of(&k) == Some(i as u32),
            Error::InvalidConfig,
        )?;
    }
    Ok(())
}

fn store_attestors(env: &Env, keys: Vec<BytesN<32>>, threshold: u32) -> Result<(), Error> {
    check_attestors(&keys, threshold)?;
    env.storage().instance().set(
        &DataKey::Attestors,
        &AttestorSet {
            keys: keys.clone(),
            threshold,
        },
    );
    AttestorsSet { keys, threshold }.publish(env);
    Ok(())
}

fn load_series(env: &Env, series: &Symbol) -> Result<SeriesConfig, Error> {
    let key = DataKey::Series(series.clone());
    let p = env.storage().persistent();
    let cfg: SeriesConfig = p.get(&key).ok_or(Error::SeriesUnknown)?;
    p.extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
    Ok(cfg)
}

fn load_period(env: &Env, series: &Symbol, period: u32) -> PeriodState {
    let key = DataKey::Period(series.clone(), period);
    let p = env.storage().persistent();
    match p.get::<_, PeriodState>(&key) {
        Some(state) => {
            p.extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
            state
        }
        None => PeriodState {
            vintages: Vec::new(env),
            skipped: Vec::new(env),
        },
    }
}

fn save_period(env: &Env, series: &Symbol, period: u32, state: &PeriodState) {
    let key = DataKey::Period(series.clone(), period);
    let p = env.storage().persistent();
    p.set(&key, state);
    p.extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

/// PLAN C10: a government anchor names a real posting made at or after the
/// release and not in the future; an attested-only vintage has an all-zero anchor.
fn check_anchor(env: &Env, v: &VintageInput, now: u64) -> Result<(), Error> {
    let a = &v.anchor;
    let zero = BytesN::from_array(env, &[0u8; 32]);
    match a.tier {
        Tier::GovAnchored => {
            ensure(
                a.tx_hash != zero && a.ledger != 0 && a.posted_at <= now,
                Error::InvalidAnchor,
            )?;
            ensure(a.posted_at >= v.released_at, Error::AnchorBeforeRelease)
        }
        Tier::AttestedOnly => ensure(
            a.tx_hash == zero && a.ledger == 0 && a.posted_at == 0,
            Error::InvalidAnchor,
        ),
    }
}

fn with_computed_status(env: &Env, state: PeriodState) -> PeriodState {
    let now = env.ledger().timestamp();
    let mut out = Vec::new(env);
    for mut v in state.vintages.iter() {
        v.status = effective_status(&v, now);
        out.push_back(v);
    }
    PeriodState {
        vintages: out,
        skipped: state.skipped,
    }
}

#[contract]
pub struct Oracle;

#[contractimpl]
impl Oracle {
    /// `challenge_window` and `as_of_grace` are in seconds. `bond_amount` is
    /// taken from a challenger in `bond_token` (0 disables the bond).
    pub fn __constructor(
        env: Env,
        admin: Address,
        attestors: Vec<BytesN<32>>,
        threshold: u32,
        challenge_window: u64,
        bond_token: Address,
        bond_amount: i128,
        as_of_grace: u64,
    ) -> Result<(), Error> {
        ensure(
            challenge_window > 0 && bond_amount >= 0,
            Error::InvalidConfig,
        )?;
        env.storage().instance().set(
            &DataKey::Config,
            &OracleConfig {
                admin,
                challenge_window,
                bond_token,
                bond_amount,
                as_of_grace,
            },
        );
        store_attestors(&env, attestors, threshold)?;
        bump_instance(&env);
        Ok(())
    }

    // -- admin ---------------------------------------------------------------

    /// Registers a series once; its configuration can never change (PLAN C9).
    pub fn register_series(
        env: Env,
        series: Symbol,
        unit: Symbol,
        scale: u32,
        labels: Vec<Symbol>,
    ) -> Result<(), Error> {
        bump_instance(&env);
        require_admin(&env);
        let key = DataKey::Series(series.clone());
        let p = env.storage().persistent();
        ensure(!p.has(&key), Error::SeriesExists)?;
        ensure(
            !labels.is_empty() && labels.len() <= MAX_LABELS && scale <= MAX_SCALE,
            Error::InvalidSeries,
        )?;
        for (i, l) in labels.iter().enumerate() {
            ensure(
                labels.first_index_of(&l) == Some(i as u32),
                Error::InvalidSeries,
            )?;
        }
        p.set(
            &key,
            &SeriesConfig {
                unit: unit.clone(),
                scale,
                labels: labels.clone(),
            },
        );
        p.extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
        SeriesRegistered {
            series,
            unit,
            scale,
            labels,
        }
        .publish(&env);
        Ok(())
    }

    /// Marks a cancelled release so later labels can proceed and policies
    /// that need it resolve to `Unavailable` (PLAN C6).
    pub fn skip_label(env: Env, series: Symbol, period: u32, label: Symbol) -> Result<(), Error> {
        bump_instance(&env);
        require_admin(&env);
        let cfg = load_series(&env, &series)?;
        ensure(label_index(&cfg, &label).is_some(), Error::LabelNotAllowed)?;
        let mut state = load_period(&env, &series, period);
        ensure(!is_skipped(&state, &label), Error::LabelSkipped)?;
        ensure(live_vintage(&state, &label).is_none(), Error::LabelExists)?;
        state.skipped.push_back(label.clone());
        save_period(&env, &series, period, &state);
        Skipped {
            series,
            period,
            label,
        }
        .publish(&env);
        Ok(())
    }

    /// Settles a disputed vintage. `keep = true` makes it final and pays the
    /// bond to the admin; `keep = false` voids it and refunds the challenger.
    pub fn resolve_dispute(
        env: Env,
        series: Symbol,
        period: u32,
        label: Symbol,
        keep: bool,
    ) -> Result<(), Error> {
        bump_instance(&env);
        let cfg = require_admin(&env);
        load_series(&env, &series)?;
        let mut state = load_period(&env, &series, period);
        let (i, mut v) = live_vintage(&state, &label).ok_or(Error::VintageNotFound)?;
        ensure(v.status == Status::Disputed, Error::NotDisputed)?;
        let bond_to = if keep {
            v.status = Status::Final;
            cfg.admin.clone()
        } else {
            v.status = Status::Voided;
            // `challenge` stored it when it made the record `Disputed`.
            v.challenger.clone().unwrap()
        };
        state.vintages.set(i, v);
        save_period(&env, &series, period, &state);
        if cfg.bond_amount > 0 {
            token::Client::new(&env, &cfg.bond_token).transfer(
                &env.current_contract_address(),
                &bond_to,
                &cfg.bond_amount,
            );
        }
        DisputeResolved {
            series,
            period,
            label,
            keep,
            bond_to,
        }
        .publish(&env);
        Ok(())
    }

    /// Replaces the attestor keys and threshold (PLAN C4).
    pub fn set_attestors(
        env: Env,
        attestors: Vec<BytesN<32>>,
        threshold: u32,
    ) -> Result<(), Error> {
        bump_instance(&env);
        require_admin(&env);
        store_attestors(&env, attestors, threshold)
    }

    // -- permissionless ------------------------------------------------------

    /// Anyone may submit a vintage signed by at least `threshold` attestors.
    /// Checks run in SPEC §5.1 order: series and label, label order, release
    /// times, anchor, document hash, signatures.
    pub fn propose(
        env: Env,
        series: Symbol,
        period: u32,
        v: VintageInput,
        sigs: Vec<AttestorSig>,
    ) -> Result<(), Error> {
        bump_instance(&env);
        let now = env.ledger().timestamp();
        let cfg = load_config(&env);

        // 1. The series is registered and the label belongs to it.
        let sc = load_series(&env, &series)?;
        let idx = label_index(&sc, &v.label).ok_or(Error::LabelNotAllowed)?;
        let mut state = load_period(&env, &series, period);

        // 2. Label order (PLAN C1, C2, C6).
        ensure(!is_skipped(&state, &v.label), Error::LabelSkipped)?;
        ensure(live_vintage(&state, &v.label).is_none(), Error::LabelExists)?;
        let attempt = voided_count(&state, &v.label);
        ensure(attempt <= MAX_REPROPOSALS, Error::TooManyAttempts)?;
        for l in sc.labels.iter().take(idx as usize) {
            ensure(
                live_vintage(&state, &l).is_some() || is_skipped(&state, &l),
                Error::LabelOutOfOrder,
            )?;
        }

        // 3. Release times: not in the future, and strictly between the
        //    non-voided records of earlier and later labels.
        ensure(v.released_at <= now, Error::ReleaseInFuture)?;
        for (j, l) in sc.labels.iter().enumerate() {
            let j = j as u32;
            if let Some((_, w)) = live_vintage(&state, &l) {
                let other = w.input.released_at;
                // `j == idx` can't come up: step 2 refused a label with a live
                // record, and a series has each label once. It stays because
                // the deployed contract has it.
                let in_order = (j < idx && other < v.released_at)
                    || (j > idx && v.released_at < other)
                    || j == idx;
                ensure(in_order, Error::ReleaseNotMonotonic)?;
            }
        }

        // 4. Anchor (PLAN C10).
        check_anchor(&env, &v, now)?;

        // 5. The document is not already used by a non-voided record (PLAN C2).
        for w in state.vintages.iter() {
            ensure(
                w.status == Status::Voided || w.input.doc_sha256 != v.doc_sha256,
                Error::DuplicateDocHash,
            )?;
        }

        // 6. Signatures: enough of them, strictly increasing indices, known
        //    keys. `ed25519_verify` traps on an invalid signature.
        let set = attestor_set(&env);
        ensure(sigs.len() >= set.threshold, Error::ThresholdNotMet)?;
        let claim = canonical_claim(
            &env,
            &env.ledger().network_id(),
            &env.current_contract_address(),
            &series,
            period,
            attempt,
            &v,
        );
        let message: Bytes = claim_message(&env, &claim).into();
        let mut prev: Option<u32> = None;
        for s in sigs.iter() {
            if let Some(p) = prev {
                ensure(s.index > p, Error::DuplicateSigner)?;
            }
            let key = set.keys.get(s.index).ok_or(Error::UnknownAttestor)?;
            env.crypto().ed25519_verify(&key, &message, &s.sig);
            prev = Some(s.index);
        }

        let finalizes_at = now.saturating_add(cfg.challenge_window);
        state.vintages.push_back(Vintage {
            input: v.clone(),
            attempt,
            proposed_at: now,
            finalizes_at,
            status: Status::Proposed,
            challenger: None,
        });
        save_period(&env, &series, period, &state);
        Proposed {
            series,
            period,
            label: v.label,
            attempt,
            value: v.value,
            released_at: v.released_at,
            doc_sha256: v.doc_sha256,
            tier: v.anchor.tier,
            anchor_tx: v.anchor.tx_hash,
            finalizes_at,
        }
        .publish(&env);
        Ok(())
    }

    /// Disputes a vintage inside its challenge window and escrows the bond.
    pub fn challenge(
        env: Env,
        challenger: Address,
        series: Symbol,
        period: u32,
        label: Symbol,
        reason: BytesN<32>,
    ) -> Result<(), Error> {
        bump_instance(&env);
        challenger.require_auth();
        let cfg = load_config(&env);
        load_series(&env, &series)?;
        let mut state = load_period(&env, &series, period);
        let (i, mut v) = live_vintage(&state, &label).ok_or(Error::VintageNotFound)?;
        ensure(v.status != Status::Disputed, Error::AlreadyDisputed)?;
        ensure(v.status != Status::Final, Error::AlreadyFinal)?;
        ensure(
            env.ledger().timestamp() < v.finalizes_at,
            Error::ChallengeWindowClosed,
        )?;
        // Taking the bond before storing the dispute is safe. The host refuses
        // a call back into a contract that is still running, and a failure
        // further down undoes the transfer. When the token refuses, its code
        // comes back: 10, too little balance, reads as `DuplicateSigner` here.
        if cfg.bond_amount > 0 {
            token::Client::new(&env, &cfg.bond_token).transfer(
                &challenger,
                env.current_contract_address(),
                &cfg.bond_amount,
            );
        }
        v.status = Status::Disputed;
        v.challenger = Some(challenger.clone());
        state.vintages.set(i, v);
        save_period(&env, &series, period, &state);
        Challenged {
            series,
            period,
            label,
            challenger,
            reason,
            bond: cfg.bond_amount,
        }
        .publish(&env);
        Ok(())
    }

    // -- reads, which nobody has to sign -------------------------------------

    /// Resolves a policy for (series, period). Extends the entries it reads.
    pub fn resolve(
        env: Env,
        series: Symbol,
        period: u32,
        policy: Policy,
    ) -> Result<Resolution, Error> {
        bump_instance(&env);
        let sc = load_series(&env, &series)?;
        if let Policy::Label(l) = &policy {
            ensure(label_index(&sc, l).is_some(), Error::LabelNotAllowed)?;
        }
        let state = load_period(&env, &series, period);
        Ok(resolve_policy(
            &sc,
            &state,
            &policy,
            env.ledger().timestamp(),
            load_config(&env).as_of_grace,
        ))
    }

    // The unit, scale and labels of a registered series, else `SeriesUnknown`.
    pub fn series(env: Env, id: Symbol) -> Result<SeriesConfig, Error> {
        bump_instance(&env);
        load_series(&env, &id)
    }

    /// Every record for (series, period) with its status computed for now.
    pub fn vintages(env: Env, series: Symbol, period: u32) -> Result<Vec<Vintage>, Error> {
        Ok(Self::period(env, series, period)?.vintages)
    }

    /// Records and skipped labels for (series, period), statuses computed.
    pub fn period(env: Env, series: Symbol, period: u32) -> Result<PeriodState, Error> {
        bump_instance(&env);
        load_series(&env, &series)?;
        let state = load_period(&env, &series, period);
        Ok(with_computed_status(&env, state))
    }

    // The keys that may sign, by index, and how many of them a proposal needs.
    pub fn attestors(env: Env) -> AttestorSet {
        bump_instance(&env);
        attestor_set(&env)
    }

    // The constructor's values, except for the attestors.
    pub fn config(env: Env) -> OracleConfig {
        bump_instance(&env);
        load_config(&env)
    }
}

#[cfg(test)]
mod invariants;
#[cfg(test)]
mod test;
#[cfg(test)]
mod vectors;
