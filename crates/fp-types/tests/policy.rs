//! The three policies (SPEC §5.1, PLAN C3, C6 and C8), with every answer
//! worked out by hand, and what the oracle asks about the stored records.

use fp_types::{
    effective_status, label_index, resolve_policy, voided_count, Anchor, PeriodState, Policy,
    Resolution, SeriesConfig,
    Status::{self, *},
    Tier, Vintage, VintageInput,
};
use soroban_sdk::{BytesN, Env, Symbol, Vec};
use Answer::*;

/// Label, value, release time and the end of the challenge window.
type Record = (&'static str, i128, u64, u64);
const ADV: Record = ("ADV", 34, 1_000, 2_000);
const SECOND: Record = ("SECOND", 43, 3_000, 4_000);
/// ADV proposed again after a void.
const NEW_ADV: Record = ("ADV", 35, 1_000, 6_000);
const GRACE: u64 = 100;

#[derive(Clone, Copy)]
enum Answer {
    Ready(Record),
    Pending,
    Unavailable,
}

/// The stored records in the order they were proposed, the skipped labels and
/// the time. Then the answers to `FirstPrint`, `Label(SECOND)` and
/// `AsOf(3_000)`.
type Row = (
    &'static [(Record, Status)],
    &'static [&'static str],
    u64,
    [Answer; 3],
);

#[rustfmt::skip]
const TABLE: &[Row] = &[
    (&[], &[], 9_000, [Pending, Pending, Pending]),

    // ADV's window ends at 2_000, unless the admin rules before.
    (&[(ADV, Proposed)], &[], 1_999, [Pending, Pending, Pending]),
    (&[(ADV, Proposed)], &[], 2_000, [Ready(ADV), Pending, Pending]),
    (&[(ADV, Final)], &[], 1_999, [Ready(ADV), Pending, Pending]),

    // The grace period of `AsOf(3_000)` ends at 3_100, SECOND's window at 4_000.
    (&[(ADV, Proposed)], &[], 3_099, [Ready(ADV), Pending, Pending]),
    (&[(ADV, Proposed)], &[], 3_100, [Ready(ADV), Pending, Ready(ADV)]),
    (&[(ADV, Proposed), (SECOND, Proposed)], &[], 3_999, [Ready(ADV), Pending, Pending]),
    (&[(ADV, Proposed), (SECOND, Proposed)], &[], 4_000, [Ready(ADV), Ready(SECOND), Ready(SECOND)]),

    // Time doesn't settle a dispute.
    (&[(ADV, Disputed), (SECOND, Proposed)], &[], 9_000, [Pending, Ready(SECOND), Pending]),
    (&[(ADV, Proposed), (SECOND, Disputed)], &[], 9_000, [Ready(ADV), Pending, Pending]),

    // A voided record doesn't count. The next label is no first print.
    (&[(ADV, Voided), (SECOND, Proposed)], &[], 9_000, [Pending, Ready(SECOND), Ready(SECOND)]),
    (&[(ADV, Proposed), (SECOND, Voided)], &[], 9_000, [Ready(ADV), Pending, Ready(ADV)]),

    // The latest release answers `AsOf`, not the latest proposal.
    (&[(ADV, Voided), (SECOND, Proposed), (NEW_ADV, Proposed)], &[], 5_999, [Pending, Ready(SECOND), Pending]),
    (&[(ADV, Voided), (SECOND, Proposed), (NEW_ADV, Proposed)], &[], 6_000, [Ready(NEW_ADV), Ready(SECOND), Ready(SECOND)]),

    // With ADV skipped, SECOND is the first print. A skipped label never comes.
    (&[], &["ADV"], 9_000, [Pending, Pending, Pending]),
    (&[(SECOND, Proposed)], &["ADV"], 9_000, [Ready(SECOND), Ready(SECOND), Ready(SECOND)]),
    (&[(ADV, Proposed)], &["SECOND"], 9_000, [Ready(ADV), Unavailable, Ready(ADV)]),
    (&[(ADV, Voided)], &["SECOND"], 9_000, [Pending, Unavailable, Pending]),
    (&[], &["ADV", "SECOND"], 3_099, [Unavailable, Unavailable, Pending]),
    (&[], &["ADV", "SECOND"], 3_100, [Unavailable, Unavailable, Unavailable]),
];

fn labels(env: &Env, names: &[&str]) -> Vec<Symbol> {
    Vec::from_iter(env, names.iter().map(|l| Symbol::new(env, l)))
}

fn vintage(
    env: &Env,
    (label, value, released_at, finalizes_at): Record,
    status: Status,
) -> Vintage {
    let zeros = BytesN::from_array(env, &[0; 32]);
    Vintage {
        input: VintageInput {
            label: Symbol::new(env, label),
            value,
            released_at,
            doc_sha256: zeros.clone(),
            anchor: Anchor {
                tier: Tier::AttestedOnly,
                tx_hash: zeros.clone(),
                ledger: 0,
                posted_at: 0,
            },
            extractor: zeros,
        },
        attempt: 0,
        proposed_at: released_at,
        finalizes_at,
        status,
        challenger: None,
    }
}

fn series(env: &Env) -> SeriesConfig {
    SeriesConfig {
        unit: Symbol::new(env, "pct"),
        scale: 1,
        labels: labels(env, &["ADV", "SECOND"]),
    }
}

fn period(env: &Env, records: &[(Record, Status)], skipped: &[&str]) -> PeriodState {
    PeriodState {
        vintages: Vec::from_iter(env, records.iter().map(|&(r, s)| vintage(env, r, s))),
        skipped: labels(env, skipped),
    }
}

fn resolve(
    env: &Env,
    records: &[(Record, Status)],
    skipped: &[&str],
    policy: &Policy,
    now: u64,
) -> Resolution {
    let state = period(env, records, skipped);
    resolve_policy(&series(env), &state, policy, now, GRACE)
}

fn resolution(env: &Env, answer: Answer) -> Resolution {
    match answer {
        Ready((label, value, released_at, _)) => {
            Resolution::Ready(value, Symbol::new(env, label), released_at)
        }
        Pending => Resolution::Pending,
        Unavailable => Resolution::Unavailable,
    }
}

#[test]
fn every_policy_answers_as_in_the_table() {
    let env = Env::default();
    let policies = [
        Policy::FirstPrint,
        Policy::Label(Symbol::new(&env, "SECOND")),
        Policy::AsOf(3_000),
    ];
    for &(records, skipped, now, answers) in TABLE {
        for (policy, answer) in policies.iter().zip(answers) {
            assert_eq!(
                resolve(&env, records, skipped, policy, now),
                resolution(&env, answer),
                "{policy:?} at {now} with {records:?}, skipped {skipped:?}"
            );
        }
    }
}

#[test]
fn as_of_counts_a_release_from_its_own_second_on() {
    let env = Env::default();
    let both = [(ADV, Final), (SECOND, Final)];
    let as_of = |t, now| resolve(&env, &both, &[], &Policy::AsOf(t), now);
    assert_eq!(as_of(2_999, 9_000), resolution(&env, Ready(ADV)));
    assert_eq!(as_of(3_000, 9_000), resolution(&env, Ready(SECOND)));
    assert_eq!(as_of(999, 9_000), resolution(&env, Pending));
    // The end of this grace period doesn't fit a u64.
    assert_eq!(as_of(u64::MAX, 9_000), resolution(&env, Pending));
}

#[test]
fn a_proposed_record_turns_final_when_its_window_ends() {
    let env = Env::default();
    let status = |stored, now| effective_status(&vintage(&env, ADV, stored), now);
    assert_eq!(status(Proposed, 1_999), Proposed);
    assert_eq!(status(Proposed, 2_000), Final);
    // Time changes no other status.
    for stored in [Final, Disputed, Voided] {
        assert_eq!(status(stored, 1_999), stored);
        assert_eq!(status(stored, 2_000), stored);
    }
}

#[test]
fn an_attempt_is_numbered_by_the_voided_records_of_its_label() {
    let env = Env::default();
    let attempt = |records| voided_count(&period(&env, records, &[]), &Symbol::new(&env, "ADV"));
    assert_eq!(attempt(&[]), 0);
    assert_eq!(attempt(&[(ADV, Final), (SECOND, Voided)]), 0);
    assert_eq!(attempt(&[(ADV, Voided), (SECOND, Final)]), 1);
    assert_eq!(attempt(&[(ADV, Voided), (NEW_ADV, Proposed)]), 1);
    assert_eq!(attempt(&[(ADV, Voided), (NEW_ADV, Voided)]), 2);
}

#[test]
fn a_label_is_found_by_its_place_in_the_series() {
    let env = Env::default();
    let index = |label| label_index(&series(&env), &Symbol::new(&env, label));
    let found = ["ADV", "SECOND", "THIRD"].map(index);
    assert_eq!(found, [Some(0), Some(1), None]);
}
