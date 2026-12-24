//! Swap tests: every error, every pair of oracle answers, who signs and who
//! gets paid what, and two properties: no money is created, stuck or taken
//! from another swap, and a note on the first print plus this swap pays what
//! the note on the second estimate does.
extern crate std;

use super::*;
use fp_note::{NoteContract, NoteContractClient, Terms as NoteTerms};
use proptest::prelude::*;
use soroban_sdk::{
    contract, contractimpl, symbol_short,
    testutils::{Address as _, AuthorizedFunction, AuthorizedInvocation, Events as _, Ledger as _},
    token::{StellarAssetClient, TokenClient},
    Event, IntoVal,
};

const FALLBACK: u64 = 1_800_000_000;
const XLM: i128 = 10_000_000;
const NOTIONAL: i128 = 1_000 * XLM;
const STAKE: i128 = 50 * XLM; // 5% of it
const FUNDS: i128 = 100 * NOTIONAL;

/// Answers `FirstPrint` and `Label("SECOND")` with whatever the test set.
#[contract]
struct MockOracle;

#[contractimpl]
impl MockOracle {
    pub fn set(env: Env, first: Resolution, second: Resolution) {
        env.storage()
            .instance()
            .set(&symbol_short!("a"), &(first, second));
    }

    pub fn resolve(env: Env, series: Symbol, _period: u32, policy: Policy) -> Resolution {
        assert_eq!(series, Symbol::new(&env, "US_REAL_GDP_SAAR"));
        let (first, second): (Resolution, Resolution) = env
            .storage()
            .instance()
            .get(&symbol_short!("a"))
            .unwrap_or((Resolution::Pending, Resolution::Pending));
        match policy {
            Policy::FirstPrint => first,
            Policy::Label(l) if l == symbol_short!("SECOND") => second,
            _ => panic!("label not allowed"),
        }
    }
}

struct Setup {
    env: Env,
    swaps: SwapContractClient<'static>,
    oracle: Address,
    token: Address,
    long: Address,
    short: Address,
}

fn setup() -> Setup {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(FALLBACK - 1);
    let token = env
        .register_stellar_asset_contract_v2(Address::generate(&env))
        .address();
    let [long, short] = [(); 2].map(|_| Address::generate(&env));
    for a in [&long, &short] {
        StellarAssetClient::new(&env, &token).mint(a, &FUNDS);
    }
    Setup {
        swaps: SwapContractClient::new(&env, &env.register(SwapContract, ())),
        oracle: env.register(MockOracle, ()),
        env,
        token,
        long,
        short,
    }
}

fn second() -> Policy {
    Policy::Label(symbol_short!("SECOND"))
}

fn ready(value: i128) -> Resolution {
    Resolution::Ready(value, symbol_short!("X"), 1)
}

impl Setup {
    fn terms(&self) -> Terms {
        Terms {
            oracle: self.oracle.clone(),
            period: 20263,
            from: Policy::FirstPrint,
            to: second(),
            long: self.long.clone(),
            short: self.short.clone(),
            notional: NOTIONAL,
            cap_bps: 500,
            token: self.token.clone(),
            fallback_at: FALLBACK,
        }
    }

    fn answer(&self, first: Resolution, second: Resolution) {
        MockOracleClient::new(&self.env, &self.oracle).set(&first, &second);
    }

    fn balance(&self, a: &Address) -> i128 {
        TokenClient::new(&self.env, &self.token).balance(a)
    }

    /// What each side has won or lost once its swaps are over.
    fn gains(&self) -> (i128, i128) {
        (
            self.balance(&self.long) - FUNDS,
            self.balance(&self.short) - FUNDS,
        )
    }
}

#[test]
fn an_upward_revision_pays_the_long_side() {
    let s = setup();
    let id = s.swaps.open(&s.terms());
    s.answer(ready(34), ready(43)); // Q3 2026
    assert_eq!(s.swaps.revision_bps(&id), 90);
    assert_eq!(s.swaps.settle(&id), 9 * XLM);
    assert_eq!(s.gains(), (9 * XLM, -9 * XLM));
}

#[test]
fn a_downward_revision_pays_the_short_side() {
    let s = setup();
    let id = s.swaps.open(&s.terms());
    s.answer(ready(20), ready(16)); // Q1 2026
    assert_eq!(s.swaps.revision_bps(&id), -40);
    assert_eq!(s.swaps.settle(&id), -4 * XLM);
    assert_eq!(s.gains(), (-4 * XLM, 4 * XLM));
}

#[test]
fn a_larger_revision_pays_the_cap() {
    for (first, second, amount) in [(-10, 60, STAKE), (60, -10, -STAKE)] {
        let s = setup();
        let id = s.swaps.open(&s.terms());
        s.answer(ready(first), ready(second));
        assert_eq!(s.swaps.settle(&id), amount);
        assert_eq!(s.gains(), (amount, -amount));
    }
}

#[test]
fn both_sides_sign_the_terms_and_pay_in_the_most_they_can_lose() {
    let s = setup();
    let terms = s.terms();
    let id = s.swaps.open(&terms);
    let here = s.swaps.address.clone();
    let signed = |side: &Address| {
        let transfer = AuthorizedFunction::Contract((
            s.token.clone(),
            symbol_short!("transfer"),
            (side.clone(), here.clone(), STAKE).into_val(&s.env),
        ));
        let open = AuthorizedFunction::Contract((
            here.clone(),
            symbol_short!("open"),
            (terms.clone(),).into_val(&s.env),
        ));
        let invocation = AuthorizedInvocation {
            function: open,
            sub_invocations: std::vec![AuthorizedInvocation {
                function: transfer,
                sub_invocations: std::vec![],
            }],
        };
        (side.clone(), invocation)
    };
    assert_eq!(s.env.auths(), [signed(&s.long), signed(&s.short)]);
    assert_eq!(s.gains(), (-STAKE, -STAKE));
    assert_eq!(s.balance(&here), 2 * STAKE);
    assert_eq!(s.swaps.swap(&id), Swap { terms, paid: None });
}

#[test]
fn opening_and_settling_emit() {
    let s = setup();
    let events = |e: std::vec::Vec<soroban_sdk::xdr::ContractEvent>| {
        assert_eq!(s.env.events().all().filter_by_contract(&s.swaps.address), e);
    };
    let id = s.swaps.open(&s.terms());
    let opened = Opened {
        id,
        long: s.long.clone(),
        short: s.short.clone(),
        stake: STAKE,
    };
    events(std::vec![opened.to_xdr(&s.env, &s.swaps.address)]);
    s.answer(ready(34), ready(43));
    s.swaps.settle(&id);
    let settled = Settled {
        id,
        revision_bps: 90,
        amount: 9 * XLM,
    };
    events(std::vec![settled.to_xdr(&s.env, &s.swaps.address)]);
}

#[test]
fn anyone_can_settle_and_only_once() {
    let s = setup();
    let id = s.swaps.open(&s.terms());
    s.answer(ready(34), ready(43));
    s.env.set_auths(&[]);
    s.swaps.settle(&id);
    assert_eq!(s.balance(&s.swaps.address), 0);
    assert_eq!(s.swaps.swap(&id).paid, Some(9 * XLM));
    assert_eq!(s.swaps.try_settle(&id), Err(Ok(Error::AlreadySettled)));
    assert_eq!(s.gains(), (9 * XLM, -9 * XLM));
}

#[test]
fn a_swap_that_was_never_opened_is_unknown() {
    let s = setup();
    assert_eq!(s.swaps.open(&s.terms()), 0);
    assert_eq!(s.swaps.try_swap(&1), Err(Ok(Error::SwapUnknown)));
    assert_eq!(s.swaps.try_settle(&1), Err(Ok(Error::SwapUnknown)));
    assert_eq!(s.swaps.try_revision_bps(&1), Err(Ok(Error::SwapUnknown)));
}

#[test]
fn a_missing_answer_waits_and_then_returns_the_money() {
    for (first, second) in [
        (Resolution::Pending, Resolution::Pending),
        (ready(34), Resolution::Pending),
        (Resolution::Pending, ready(43)),
    ] {
        let s = setup();
        let id = s.swaps.open(&s.terms());
        s.answer(first, second);
        assert_eq!(s.swaps.try_revision_bps(&id), Err(Ok(Error::NotFinalYet)));
        assert_eq!(s.swaps.try_settle(&id), Err(Ok(Error::NotFinalYet)));
        s.env.ledger().set_timestamp(FALLBACK);
        assert_eq!(s.swaps.settle(&id), 0);
        assert_eq!(s.gains(), (0, 0));
    }
}

#[test]
fn a_cancelled_estimate_returns_the_money_at_once() {
    for (first, second) in [
        (ready(34), Resolution::Unavailable),
        (Resolution::Unavailable, Resolution::Pending),
    ] {
        let s = setup();
        let id = s.swaps.open(&s.terms());
        s.answer(first, second);
        assert_eq!(s.swaps.settle(&id), 0);
        assert_eq!(s.gains(), (0, 0));
    }
}

#[test]
fn answers_that_come_after_the_fallback_still_count() {
    let s = setup();
    let id = s.swaps.open(&s.terms());
    s.env.ledger().set_timestamp(FALLBACK + 1);
    s.answer(ready(34), ready(43));
    assert_eq!(s.swaps.settle(&id), 9 * XLM);
}

#[test]
#[should_panic(expected = "label not allowed")]
fn a_policy_the_oracle_rejects_cannot_be_swapped() {
    let s = setup();
    let mut t = s.terms();
    t.to = Policy::Label(symbol_short!("FOURTH"));
    s.swaps.open(&t);
}

#[test]
fn invalid_terms_cannot_be_opened() {
    let broken: [fn(&mut Terms); 5] = [
        |t| t.notional = 0,
        |t| t.cap_bps = 0,
        |t| t.cap_bps = 10_001,
        |t| t.to = t.from.clone(),
        |t| t.short = t.long.clone(),
    ];
    let s = setup();
    for change in broken {
        let mut t = s.terms();
        change(&mut t);
        assert_eq!(s.swaps.try_open(&t), Err(Ok(Error::InvalidTerms)));
    }
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(64))]

    /// Whatever the terms and the answers, each swap pays out exactly what its
    /// own two sides paid in, and leaves the other swap's money alone.
    #[test]
    fn nothing_is_created_stuck_or_taken_from_another_swap(
        notional in 1i128..=FUNDS / 2,
        cap_bps in 1i128..=10_000,
        first in -400i128..=400,
        revised in -400i128..=400,
    ) {
        let s = setup();
        let mut t = s.terms();
        t.notional = notional;
        t.cap_bps = cap_bps;
        let (a, b) = (s.swaps.open(&t), s.swaps.open(&s.terms()));
        s.answer(ready(first), ready(revised));
        let gain = s.swaps.settle(&a);
        prop_assert_eq!(s.gains(), (gain - STAKE, -gain - STAKE));
        prop_assert!(gain.abs() <= notional * cap_bps / BPS);
        prop_assert!(gain == 0 || (gain > 0) == (revised > first));
        prop_assert_eq!(s.balance(&s.swaps.address), 2 * STAKE);
        s.swaps.settle(&b);
        prop_assert_eq!(s.balance(&s.swaps.address), 0);
    }

    /// The holder of a note on the first print who is long this swap ends up
    /// with the coupon of the note on the second estimate.
    #[test]
    fn a_note_on_one_estimate_plus_the_swap_is_the_note_on_the_other(
        first in -99i128..=99,
        revised in -99i128..=99,
        principal in 1i128..=1_000,
    ) {
        let s = setup();
        let principal = principal * XLM;
        let note = |policy: Policy, holder: &Address| {
            let terms = NoteTerms {
                oracle: s.oracle.clone(),
                period: 20263,
                policy,
                base_bps: 1_000,
                cap_bps: 2_000,
                principal,
                token: s.token.clone(),
                issuer: s.short.clone(),
                holder: holder.clone(),
                fallback_at: FALLBACK,
            };
            NoteContractClient::new(&s.env, &s.env.register(NoteContract, (terms,)))
        };
        let other = Address::generate(&s.env);
        let first_note = note(Policy::FirstPrint, &s.long);
        let second_note = note(second(), &other);
        let mut t = s.terms();
        t.notional = principal;
        t.cap_bps = 2_000;
        let id = s.swaps.open(&t);
        s.answer(ready(first), ready(revised));
        first_note.pay();
        s.swaps.settle(&id);
        second_note.pay();
        prop_assert_eq!(s.balance(&s.long) - FUNDS, s.balance(&other));
    }
}
