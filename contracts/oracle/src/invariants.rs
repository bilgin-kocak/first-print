//! Model-based property tests: random sequences of proposals, challenges,
//! dispute rulings, skips and clock moves against the real contract, with the
//! oracle's invariants checked after every step (SPEC §5.1, PLAN C1–C8).
extern crate std;

use super::test::{gdp, setup, Setup, BOND, GRACE, Q3, R_ADV, R_SECOND, R_THIRD, WINDOW};
use super::*;
use fp_testkit::{gov, model};
use proptest::prelude::*;
use soroban_sdk::{testutils::Ledger as _, BytesN};
use std::vec::Vec as StdVec;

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
    // A label waits for the ones before it, so the first comes up most often.
    let label = || prop_oneof![3 => Just(0usize), 2 => Just(1), 1 => Just(2)];
    // Half of the moves end a window to the second, or stop a second short.
    let seconds = prop_oneof![
        3 => 0..2 * WINDOW,
        2 => Just(WINDOW - 1),
        1 => Just(WINDOW),
    ];
    prop_oneof![
        4 => (label(), -50i128..80).prop_map(|(label, value)| Op::Propose { label, value }),
        2 => label().prop_map(|label| Op::Challenge { label }),
        2 => (label(), any::<bool>()).prop_map(|(label, keep)| Op::Rule { label, keep }),
        2 => (0usize..3).prop_map(|label| Op::Skip { label }),
        3 => seconds.prop_map(|seconds| Op::Advance { seconds }),
    ]
}

fn sym(s: &Setup, label: usize) -> Symbol {
    Symbol::new(&s.env, LABELS[label])
}

/// Every call has to be accepted or refused as the model says.
fn apply(s: &Setup, op: &Op, labels: &Vec<Symbol>, doc: &mut u8) {
    let (series, state) = (gdp(&s.env), stored(s));
    let now = s.env.ledger().timestamp();
    match *op {
        Op::Propose { label, value } => {
            *doc = doc.wrapping_add(1);
            let v = gov(&s.env, LABELS[label], value, RELEASED[label], *doc);
            let sigs = s.sign(Q3, &v, &[0, 1]);
            let allowed = model::accepts_proposal(labels, &state, &v, now);
            let answer = s.client.try_propose(&series, &Q3, &v, &sigs);
            model::check_answer(answer, allowed, op);
        }
        Op::Challenge { label } => {
            let c = s.funded_challenger();
            let reason = BytesN::from_array(&s.env, &[9; 32]);
            let label = sym(s, label);
            let allowed = model::accepts_challenge(&state, &label, now);
            let answer = s.client.try_challenge(&c, &series, &Q3, &label, &reason);
            model::check_answer(answer, allowed, op);
        }
        Op::Rule { label, keep } => {
            let label = sym(s, label);
            let allowed = model::accepts_ruling(&state, &label, now);
            let answer = s.client.try_resolve_dispute(&series, &Q3, &label, &keep);
            model::check_answer(answer, allowed, op);
        }
        Op::Skip { label } => {
            let label = sym(s, label);
            let allowed = model::accepts_skip(labels, &state, &label, now);
            let answer = s.client.try_skip_label(&series, &Q3, &label);
            model::check_answer(answer, allowed, op);
        }
        Op::Advance { seconds } => s.env.ledger().set_timestamp(now + seconds),
    }
}

/// The records as stored, before any status is computed.
fn stored(s: &Setup) -> PeriodState {
    let load = || load_period(&s.env, &gdp(&s.env), Q3);
    s.env.as_contract(&s.id, load)
}

/// `FirstPrint`, every `Label`, and `AsOf` before the first release, at the
/// first two, and on both sides of the end of the grace period.
fn policies(s: &Setup) -> StdVec<Policy> {
    let grace_over = s.env.ledger().timestamp() - GRACE;
    let times = [R_ADV - 1, R_ADV, R_SECOND, grace_over, grace_over + 1];
    let labels = (0..3).map(|l| Policy::Label(sym(s, l)));
    let named = std::iter::once(Policy::FirstPrint).chain(labels);
    named.chain(times.map(Policy::AsOf)).collect()
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(64))]

    #[test]
    fn oracle_invariants_hold_for_any_sequence(ops in prop::collection::vec(op(), 1..24)) {
        let s = setup();
        let series = gdp(&s.env);
        let labels = s.client.series(&series).labels;
        let mut doc = 0u8;
        let mut before = s.client.period(&series, &Q3);
        let mut ready_before: StdVec<(Policy, Resolution)> = StdVec::new();

        for op in &ops {
            apply(&s, op, &labels, &mut doc);
            let state = s.client.period(&series, &Q3);
            let stored = stored(&s);
            let now = s.env.ledger().timestamp();

            prop_assert_eq!(&state, &model::shown(&stored, now));
            model::check_history(&before, &state);
            model::check_attempts(&state);
            // One attempt per label, and MAX_REPROPOSALS more after a void.
            prop_assert!(state.vintages.iter().all(|v| v.attempt <= MAX_REPROPOSALS));

            // The contract escrows exactly one bond per open dispute.
            let disputed = state.vintages.iter().filter(|v| v.status == Status::Disputed).count() as i128;
            prop_assert_eq!(s.balance(&s.id), disputed * BOND);

            // A Ready answer is for good. Only a version that reaches the
            // oracle after the grace period changes an AsOf answer.
            for (p, ready) in &ready_before {
                if !matches!((op, p), (Op::Propose { .. }, Policy::AsOf(_))) {
                    prop_assert_eq!(&s.client.resolve(&series, &Q3, p), ready, "{:?}", p);
                }
            }

            // Every answer is the one the model gives.
            ready_before.clear();
            for p in policies(&s) {
                let got = s.client.resolve(&series, &Q3, &p);
                prop_assert_eq!(&got, &model::resolve(&labels, &stored, &p, now, GRACE), "{:?}", p);
                if let Resolution::Ready(..) = got {
                    ready_before.push((p, got));
                }
            }
            before = state;
        }
    }
}
