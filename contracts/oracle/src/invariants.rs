//! Model-based property tests: random sequences of proposals, challenges,
//! dispute rulings, skips and clock moves against the real contract, with the
//! oracle's invariants checked after every step (SPEC §5.1, PLAN C1–C8).
extern crate std;

use super::test::{gdp, setup, Setup, BOND, GRACE, Q3, R_ADV, R_SECOND, R_THIRD, WINDOW};
use super::*;
use fp_testkit::gov;
use fp_types::live_vintage;
use proptest::prelude::*;
use soroban_sdk::{testutils::Ledger as _, BytesN};

const LABELS: [&str; 3] = ["ADV", "SECOND", "THIRD"];
const RELEASED: [u64; 3] = [R_ADV, R_SECOND, R_THIRD];

#[derive(Clone, Debug)]
enum Op {
    Propose { label: usize, value: i128 },
    Challenge { label: usize },
    Rule { label: usize, keep: bool },
    Skip { label: usize },
    Advance { seconds: u64 },
}

fn op() -> impl Strategy<Value = Op> {
    prop_oneof![
        4 => (0usize..3, -50i128..80).prop_map(|(label, value)| Op::Propose { label, value }),
        2 => (0usize..3).prop_map(|label| Op::Challenge { label }),
        2 => (0usize..3, any::<bool>()).prop_map(|(label, keep)| Op::Rule { label, keep }),
        1 => (0usize..3).prop_map(|label| Op::Skip { label }),
        3 => (0u64..2 * WINDOW).prop_map(|seconds| Op::Advance { seconds }),
    ]
}

fn sym(s: &Setup, label: usize) -> Symbol {
    Symbol::new(&s.env, LABELS[label])
}

/// Applies `op`; contract errors are expected outcomes, not failures.
fn apply(s: &Setup, op: &Op, doc: &mut u8) {
    let series = gdp(&s.env);
    match *op {
        Op::Propose { label, value } => {
            *doc = doc.wrapping_add(1);
            let v = gov(&s.env, LABELS[label], value, RELEASED[label], *doc);
            let sigs = s.sign(Q3, &v, &[0, 1]);
            let _ = s.client.try_propose(&series, &Q3, &v, &sigs);
        }
        Op::Challenge { label } => {
            let c = s.funded_challenger();
            let reason = BytesN::from_array(&s.env, &[9; 32]);
            let _ = s
                .client
                .try_challenge(&c, &series, &Q3, &sym(s, label), &reason);
        }
        Op::Rule { label, keep } => {
            let _ = s
                .client
                .try_resolve_dispute(&series, &Q3, &sym(s, label), &keep);
        }
        Op::Skip { label } => {
            let _ = s.client.try_skip_label(&series, &Q3, &sym(s, label));
        }
        Op::Advance { seconds } => {
            let t = s.env.ledger().timestamp();
            s.env.ledger().set_timestamp(t + seconds);
        }
    }
}

/// The resolution SPEC §5.1 defines, computed from the stored state alone.
fn expected(s: &Setup, state: &PeriodState, policy: &Policy, now: u64) -> Resolution {
    let by_label = |l: &Symbol| -> Resolution {
        if state.skipped.contains(l) {
            return Resolution::Unavailable;
        }
        match live_vintage(state, l) {
            Some((_, v)) if effective_status(&v, now) == Status::Final => {
                Resolution::Ready(v.input.value, v.input.label.clone(), v.input.released_at)
            }
            _ => Resolution::Pending,
        }
    };
    match policy {
        Policy::Label(l) => by_label(l),
        Policy::FirstPrint => LABELS
            .iter()
            .map(|l| Symbol::new(&s.env, l))
            .find(|l| !state.skipped.contains(l))
            .map_or(Resolution::Unavailable, |l| by_label(&l)),
        Policy::AsOf(_) => unreachable!("AsOf is checked separately"),
    }
}

fn policies(s: &Setup) -> std::vec::Vec<Policy> {
    let mut out = std::vec![Policy::FirstPrint];
    for l in LABELS {
        out.push(Policy::Label(Symbol::new(&s.env, l)));
    }
    out
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(48))]

    #[test]
    fn oracle_invariants_hold_for_any_sequence(ops in prop::collection::vec(op(), 1..24)) {
        let s = setup();
        let series = gdp(&s.env);
        let mut doc = 0u8;
        let mut before: std::vec::Vec<Vintage> = std::vec::Vec::new();
        let mut skipped_before = 0u32;
        let mut ready_before: std::vec::Vec<(Policy, Resolution)> = std::vec::Vec::new();

        for op in &ops {
            apply(&s, op, &mut doc);
            let state = s.client.period(&series, &Q3);
            let now = s.env.ledger().timestamp();

            // Append-only: records are never removed or rewritten, a voided
            // record stays voided and a stored Final stays Final.
            prop_assert!(state.vintages.len() as usize >= before.len());
            for (i, old) in before.iter().enumerate() {
                let new = state.vintages.get(i as u32).unwrap();
                prop_assert_eq!(&new.input, &old.input);
                prop_assert_eq!(new.attempt, old.attempt);
                if old.status == Status::Voided || old.status == Status::Final {
                    prop_assert_eq!(&new.status, &old.status);
                }
            }
            prop_assert!(state.skipped.len() >= skipped_before);

            // At most one non-voided record per label; the attempt number is
            // the count of voided records before it.
            for l in LABELS {
                let l = Symbol::new(&s.env, l);
                let mut live = 0;
                let mut voided = 0u32;
                for v in state.vintages.iter().filter(|v| v.input.label == l) {
                    prop_assert_eq!(v.attempt, voided);
                    if v.status == Status::Voided { voided += 1 } else { live += 1 }
                }
                prop_assert!(live <= 1);
                prop_assert!(voided <= 3);
            }

            // The contract escrows exactly one bond per open dispute.
            let disputed = state.vintages.iter().filter(|v| v.status == Status::Disputed).count() as i128;
            prop_assert_eq!(s.balance(&s.id), disputed * BOND);

            // Every resolution matches the definition.
            for p in policies(&s) {
                let got = s.client.resolve(&series, &Q3, &p);
                prop_assert_eq!(&got, &expected(&s, &state, &p, now), "policy {:?}", p);
            }

            // AsOf(t): Pending inside the grace period; afterwards Ready only
            // on a final record released by t, and the latest such label.
            let t = R_THIRD + 1;
            match s.client.resolve(&series, &Q3, &Policy::AsOf(t)) {
                Resolution::Ready(value, label, released_at) => {
                    prop_assert!(now >= t + GRACE);
                    prop_assert!(released_at <= t);
                    let (_, v) = live_vintage(&state, &label).unwrap();
                    prop_assert_eq!(effective_status(&v, now), Status::Final);
                    prop_assert_eq!(v.input.value, value);
                    let later_final = state.vintages.iter().any(|w| {
                        w.status != Status::Voided
                            && effective_status(&w, now) == Status::Final
                            && w.input.released_at <= t
                            && w.input.released_at > released_at
                    });
                    prop_assert!(!later_final);
                }
                Resolution::Pending | Resolution::Unavailable => {}
            }

            // Moving the clock forward never changes a Ready answer.
            if let Op::Advance { .. } = op {
                for (p, r) in &ready_before {
                    prop_assert_eq!(&s.client.resolve(&series, &Q3, p), r);
                }
            }
            ready_before = policies(&s)
                .into_iter()
                .map(|p| (p.clone(), s.client.resolve(&series, &Q3, &p)))
                .filter(|(_, r)| matches!(r, Resolution::Ready(..)))
                .collect();
            before = state.vintages.iter().collect();
            skipped_before = state.skipped.len();
        }
    }
}
