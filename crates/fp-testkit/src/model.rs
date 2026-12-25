//! What `resolve` has to answer, worked out from the stored fields as SPEC
//! §5.1 and PLAN C3, C6 and C8 put it. It shares no code with
//! `fp_types::resolve_policy`, so a mistake there shows up as a difference.

use fp_types::{PeriodState, Policy, Resolution, Status, Vintage};
use soroban_sdk::{Symbol, Vec};

/// The status that a stored record has at `now`.
pub fn status(v: &Vintage, now: u64) -> Status {
    match v.status {
        Status::Proposed if v.finalizes_at <= now => Status::Final,
        stored => stored,
    }
}

/// `labels` are the series' labels in release order, `grace` is the oracle's
/// `as_of_grace`.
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
    let mut awaited: std::vec::Vec<Vintage> = match policy {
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
