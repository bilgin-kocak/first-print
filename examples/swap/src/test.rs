//! Swap tests: every error, every pair of oracle answers, who signs and who
//! gets paid what, one run on the oracle contract itself, and two properties:
//! no money is created, stuck or taken from another swap, and a note on the
//! first print plus this swap pays what the note on the second estimate does.
extern crate std;

use super::{first_print::SeriesConfig, *};
use fp_note::{
    first_print::Policy as NotePolicy, NoteContract, NoteContractClient, Terms as NoteTerms,
};
use fp_testkit::{check_renewal, gov, pubkeys, test_key, Claim, SigningKey};
use proptest::prelude::*;
use soroban_sdk::{
    contract, contractimpl, symbol_short,
    testutils::{
        storage::{Instance as _, Persistent as _},
        Address as _, AuthorizedFunction, AuthorizedInvocation, Events as _, IssuerFlags,
        Ledger as _,
    },
    token::{StellarAssetClient, TokenClient},
    vec, Event, IntoVal, Vec,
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
    pub fn __constructor(env: Env, scale: u32) {
        env.storage()
            .instance()
            .set(&symbol_short!("scale"), &scale);
    }

    pub fn series(env: Env, id: Symbol) -> SeriesConfig {
        assert_eq!(id, Symbol::new(&env, "US_REAL_GDP_SAAR"));
        SeriesConfig {
            unit: symbol_short!("pct"),
            scale: env
                .storage()
                .instance()
                .get(&symbol_short!("scale"))
                .unwrap(),
            labels: Vec::new(&env),
        }
    }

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
    let asset = env.register_stellar_asset_contract_v2(Address::generate(&env));
    asset.issuer().set_flag(IssuerFlags::RevocableFlag);
    let token = asset.address();
    let [long, short] = [(); 2].map(|_| Address::generate(&env));
    for a in [&long, &short] {
        StellarAssetClient::new(&env, &token).mint(a, &FUNDS);
    }
    Setup {
        swaps: SwapContractClient::new(&env, &env.register(SwapContract, ())),
        oracle: env.register(MockOracle, (1u32,)),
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

    /// Freezes an account, or thaws it. Stands for every account that can't take
    /// the token, such as one that has lowered the limit of its trustline.
    fn freeze(&self, a: &Address, frozen: bool) {
        StellarAssetClient::new(&self.env, &self.token).set_authorized(a, &!frozen);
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
        // One transfer. The side that lost its whole stake isn't sent a zero.
        let transfers = s.env.events().all().filter_by_contract(&s.token);
        assert_eq!(transfers.events().len(), 1);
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
    let open = Swap {
        terms,
        paid: None,
        long_held: STAKE,
        short_held: STAKE,
    };
    assert_eq!(s.swaps.swap(&id), open);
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
fn a_side_that_cannot_take_its_money_does_not_hold_up_the_other() {
    for (long_is_stuck, held, gains) in [
        (true, (59 * XLM, 0), (-STAKE, -9 * XLM)),
        (false, (0, 41 * XLM), (9 * XLM, -STAKE)),
    ] {
        let s = setup();
        let id = s.swaps.open(&s.terms());
        s.answer(ready(34), ready(43));
        let stuck = if long_is_stuck { &s.long } else { &s.short };
        s.freeze(stuck, true);
        // The second call finds the account as frozen as the first one did.
        for _ in 0..2 {
            assert_eq!(s.swaps.settle(&id), 9 * XLM);
            let swap = s.swaps.swap(&id);
            assert_eq!((swap.long_held, swap.short_held), held);
            assert_eq!(s.gains(), gains);
        }
        s.freeze(stuck, false);
        assert_eq!(s.swaps.settle(&id), 9 * XLM);
        assert_eq!(s.gains(), (9 * XLM, -9 * XLM));
        assert_eq!(s.swaps.try_settle(&id), Err(Ok(Error::AlreadySettled)));
    }
}

/// Equal shares, so that a sum of zero can't be mistaken for a difference of zero.
#[test]
fn two_sides_that_cannot_take_their_money_both_get_it_later() {
    let s = setup();
    let id = s.swaps.open(&s.terms());
    s.answer(ready(43), ready(43));
    let freeze_both = |frozen| {
        for side in [&s.long, &s.short] {
            s.freeze(side, frozen);
        }
    };
    freeze_both(true);
    assert_eq!(s.swaps.settle(&id), 0);
    let swap = s.swaps.swap(&id);
    assert_eq!((swap.long_held, swap.short_held), (STAKE, STAKE));
    freeze_both(false);
    assert_eq!(s.swaps.settle(&id), 0);
    assert_eq!(s.gains(), (0, 0));
}

#[test]
fn every_try_keeps_a_swap_alive_whose_money_waits() {
    let s = setup();
    let id = s.swaps.open(&s.terms());
    s.answer(ready(34), ready(43));
    s.freeze(&s.long, true);
    let settle = || _ = s.swaps.settle(&id);
    let swap = || s.env.storage().persistent().get_ttl(&DataKey::Swap(id));
    let instance = || s.env.storage().instance().get_ttl();
    let here = &s.swaps.address;
    check_renewal(&s.env, || s.env.as_contract(here, swap), settle);
    check_renewal(&s.env, || s.env.as_contract(here, instance), settle);
}

#[test]
fn a_share_that_waits_keeps_the_amount_that_was_fixed() {
    let s = setup();
    let id = s.swaps.open(&s.terms());
    s.env.ledger().set_timestamp(FALLBACK);
    s.freeze(&s.long, true);
    assert_eq!(s.swaps.settle(&id), 0);
    s.answer(ready(34), ready(43)); // too late for this swap
    s.freeze(&s.long, false);
    assert_eq!(s.swaps.settle(&id), 0);
    // The swap was settled once, so it says so once.
    let events = s.env.events().all().filter_by_contract(&s.swaps.address);
    assert_eq!(events, std::vec![]);
    assert_eq!(s.gains(), (0, 0));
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

/// Otherwise either side could take its money back while an answer is pending.
#[test]
fn a_fallback_that_has_passed_cannot_be_opened() {
    let s = setup();
    let mut t = s.terms();
    t.fallback_at = s.env.ledger().timestamp();
    assert_eq!(s.swaps.try_open(&t), Err(Ok(Error::InvalidTerms)));
}

/// `revision` counts one unit as 10 basis points.
#[test]
fn a_series_on_another_scale_cannot_be_swapped() {
    let s = setup();
    let mut t = s.terms();
    for scale in [0u32, 2] {
        t.oracle = s.env.register(MockOracle, (scale,));
        assert_eq!(s.swaps.try_open(&t), Err(Ok(Error::InvalidTerms)));
    }
}

/// Unlike the mock, the oracle wants two signatures on every estimate, answers
/// only when nobody can challenge it any more, and knows its labels itself.
#[test]
fn with_the_real_oracle_a_swap_settles_once_both_estimates_are_final() {
    use fp_oracle::{Oracle, OracleClient};
    let s = setup();
    let env = &s.env;
    let keys: std::vec::Vec<SigningKey> = (0..3).map(test_key).collect();
    let window = 3_600u64;
    let config = (
        Address::generate(env),
        pubkeys(env, &keys),
        2u32,
        window,
        s.token.clone(),
        0i128,
        0u64,
    );
    let oracle = OracleClient::new(env, &env.register(Oracle, config));
    let gdp = Symbol::new(env, "US_REAL_GDP_SAAR");
    let labels = vec![env, symbol_short!("ADV"), symbol_short!("SECOND")];
    oracle.register_series(&gdp, &symbol_short!("pct"), &1, &labels);
    let propose = |label: &str, value: i128, doc: u8| {
        let v = gov(env, label, value, env.ledger().timestamp() - 3_000, doc);
        let claim = Claim {
            oracle: &oracle.address,
            series: &gdp,
            period: 20263,
            attempt: 0,
            input: &v,
        };
        oracle.propose(&gdp, &20263, &v, &claim.sign(env, &keys, &[0, 1]));
    };

    let mut t = s.terms();
    t.oracle = oracle.address.clone();
    t.fallback_at = FALLBACK + 10 * window;
    let id = s.swaps.open(&t);
    // This series has no THIRD. The oracle's LabelNotAllowed keeps its code on
    // the way through, and here code 2 is SwapUnknown.
    t.to = Policy::Label(symbol_short!("THIRD"));
    assert_eq!(s.swaps.try_open(&t), Err(Ok(Error::SwapUnknown)));

    propose("ADV", 34, 1);
    env.ledger().set_timestamp(FALLBACK + window);
    propose("SECOND", 43, 2);
    assert_eq!(s.swaps.try_settle(&id), Err(Ok(Error::NotFinalYet)));
    env.ledger().set_timestamp(FALLBACK + 2 * window);
    assert_eq!(s.swaps.settle(&id), 9 * XLM);
    assert_eq!(s.gains(), (9 * XLM, -9 * XLM));
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(64))]

    /// Whatever the terms and the answers, and whoever can't take its money at
    /// first, each swap pays out exactly what its own two sides paid in, and
    /// leaves the other swap's money alone.
    #[test]
    fn nothing_is_created_stuck_or_taken_from_another_swap(
        notional in 1i128..=FUNDS / 2,
        cap_bps in 1i128..=10_000,
        first in -400i128..=400,
        revised in -400i128..=400,
        frozen in prop::array::uniform2(any::<bool>()),
    ) {
        let s = setup();
        let mut t = s.terms();
        t.notional = notional;
        t.cap_bps = cap_bps;
        let (a, b) = (s.swaps.open(&t), s.swaps.open(&s.terms()));
        s.answer(ready(first), ready(revised));
        s.freeze(&s.long, frozen[0]);
        s.freeze(&s.short, frozen[1]);
        let gain = s.swaps.settle(&a);
        let Swap { long_held, short_held, .. } = s.swaps.swap(&a);
        prop_assert!(frozen[0] || long_held == 0);
        prop_assert!(frozen[1] || short_held == 0);
        prop_assert_eq!(s.balance(&s.swaps.address), 2 * STAKE + long_held + short_held);
        s.freeze(&s.long, false);
        s.freeze(&s.short, false);
        if long_held + short_held > 0 {
            prop_assert_eq!(s.swaps.settle(&a), gain);
        }
        prop_assert_eq!(s.swaps.try_settle(&a), Err(Ok(Error::AlreadySettled)));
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
        let note = |policy: NotePolicy, holder: &Address| {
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
        let first_note = note(NotePolicy::FirstPrint, &s.long);
        let second_note = note(NotePolicy::Label(symbol_short!("SECOND")), &other);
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
