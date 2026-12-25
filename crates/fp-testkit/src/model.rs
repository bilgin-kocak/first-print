//! What the oracle has to do, worked out from its stored records as SPEC §5.1
//! and PLAN C1–C10 put it. The model shares no code with `fp_types` or the
//! contract, so a mistake there shows up as a difference.

use fp_types::{PeriodState, Policy, Resolution, Status, Tier, Vintage, VintageInput};
use soroban_sdk::{BytesN, Symbol, Vec};
use std::{cmp::Ordering, vec::Vec as StdVec};

/// The status that a stored record has at `now`.
fn status(v: &Vintage, now: u64) -> Status {
    match v.status {
        Status::Proposed if v.finalizes_at <= now => Status::Final,
        stored => stored,
    }
}

/// What readers have to see of the stored records at `now`.
pub fn shown(stored: &PeriodState, now: u64) -> PeriodState {
    let mut shown = stored.clone();
    for (i, mut v) in stored.vintages.iter().enumerate() {
        v.status = status(&v, now);
        shown.vintages.set(i as u32, v);
    }
    shown
}

/// The answer to `policy`. `labels` are the series' labels in release order,
/// `grace` is the oracle's `as_of_grace`.
pub fn resolve(
    labels: &Vec<Symbol>,
    state: &PeriodState,
    policy: &Policy,
    now: u64,
    grace: u64,
) -> Resolution {
    let live = state.vintages.iter().filter(|v| v.status != Status::Voided);
    let mut open = labels.iter().filter(|l| !state.skipped.contains(l));

    // The records that the answer waits for.
    let mut awaited: StdVec<Vintage> = match policy {
        Policy::FirstPrint | Policy::Label(_) => {
            let label = match policy {
                Policy::Label(l) => open.find(|o| o == l),
                _ => open.next(),
            };
            let Some(label) = label else {
                return Resolution::Unavailable;
            };
            live.filter(|v| v.input.label == label).collect()
        }
        Policy::AsOf(t) => {
            let grace_over = now.checked_sub(grace).is_some_and(|latest| *t <= latest);
            if !grace_over {
                return Resolution::Pending;
            }
            if open.next().is_none() {
                return Resolution::Unavailable;
            }
            live.filter(|v| v.input.released_at <= *t).collect()
        }
    };

    awaited.sort_by_key(|v| v.input.released_at);
    let all_final = awaited.iter().all(|v| status(v, now) == Status::Final);
    match awaited.pop() {
        Some(v) if all_final => {
            Resolution::Ready(v.input.value, v.input.label, v.input.released_at)
        }
        _ => Resolution::Pending,
    }
}

/// Whether `propose` has to accept `v` at `now` if its signatures are good.
pub fn accepts(labels: &Vec<Symbol>, state: &PeriodState, v: &VintageInput, now: u64) -> bool {
    let records = state.vintages.iter();
    let (voided, live): (StdVec<_>, StdVec<_>) = records.partition(|r| r.status == Status::Voided);
    let place = |l: &Symbol| labels.iter().position(|known| known == *l);
    let own = place(&v.label);

    // Its label is known and not taken, and no earlier one is still open.
    let its_turn = own.is_some()
        && labels.iter().all(|l| {
            let taken = state.skipped.contains(&l) || live.iter().any(|r| r.input.label == l);
            match place(&l).cmp(&own) {
                Ordering::Less => taken,
                Ordering::Equal => !taken,
                Ordering::Greater => true,
            }
        });
    // PLAN C2 allows three new attempts after a void.
    let retries = voided.iter().filter(|r| r.input.label == v.label).count();

    // The order of the labels is the order of the releases.
    let in_order = live
        .iter()
        .all(|r| place(&r.input.label).cmp(&own) == r.input.released_at.cmp(&v.released_at));
    let new_document = live.iter().all(|r| r.input.doc_sha256 != v.doc_sha256);

    let a = &v.anchor;
    let no_tx = a.tx_hash == BytesN::from_array(a.tx_hash.env(), &[0; 32]);
    let anchored = match a.tier {
        Tier::GovAnchored => !no_tx && a.ledger > 0 && (v.released_at..=now).contains(&a.posted_at),
        Tier::AttestedOnly => no_tx && a.ledger == 0 && a.posted_at == 0,
    };

    its_turn && retries <= 3 && v.released_at <= now && in_order && new_document && anchored
}

/// Panics unless `after` can follow `before`, both with the statuses that
/// readers see. Records are only ever added. A final or voided one never
/// changes, any other only its status and its challenger.
pub fn check_history(before: &PeriodState, after: &PeriodState) {
    let kept = after.vintages.len() >= before.vintages.len();
    assert!(kept, "a record disappeared");
    for (old, mut new) in before.vintages.iter().zip(after.vintages.iter()) {
        if !matches!(old.status, Status::Final | Status::Voided) {
            (new.status, new.challenger) = (old.status, old.challenger.clone());
        }
        assert_eq!(new, old, "a record was rewritten");
    }
    let skipped = after.skipped.slice(..before.skipped.len());
    assert_eq!(skipped, before.skipped, "a skipped label was rewritten");
}

/// Panics unless every label has at most one live record, and every record's
/// `attempt` is the number of voided ones before it.
pub fn check_attempts(state: &PeriodState) {
    for (i, v) in state.vintages.iter().enumerate() {
        let same_label = |r: &Vintage| r.input.label == v.input.label;
        let earlier: StdVec<_> = state.vintages.iter().take(i).filter(same_label).collect();
        let voided = earlier.iter().all(|r| r.status == Status::Voided);
        assert!(voided, "a second live record for one label");
        assert_eq!(v.attempt as usize, earlier.len(), "a wrong attempt number");
    }
}
