//! Note tests: every error, every oracle answer, who gets paid what, a property
//! over random terms, and one run on the oracle contract itself.
extern crate std;

use super::{first_print::SeriesConfig, *};
use fp_testkit::{check_renewal, gov, pubkeys, test_key, Claim, SigningKey};
use proptest::prelude::*;
use soroban_sdk::{
    contract, contractimpl, symbol_short,
    testutils::{
        storage::Instance as _, Address as _, AuthorizedFunction, AuthorizedInvocation,
        Events as _, IssuerFlags, Ledger as _,
    },
    token::{StellarAssetClient, TokenClient},
    vec, BytesN, ContractExecutable, Event, IntoVal, Vec,
};

const FALLBACK: u64 = 1_800_000_000;
const PRINCIPAL: i128 = 10_000_000_000; // 1,000 XLM
const FUNDS: i128 = 100 * PRINCIPAL;

/// Answers like the live oracle did for Q3 2026: 3.4% first, 4.3% second.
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

    pub fn resolve(env: Env, series: Symbol, period: u32, policy: Policy) -> Resolution {
        assert_eq!(series, Symbol::new(&env, "US_REAL_GDP_SAAR"));
        match (period, policy) {
            (_, Policy::Label(l)) if l == symbol_short!("FOURTH") => panic!("label not allowed"),
            (20263, Policy::FirstPrint) => Resolution::Ready(34, symbol_short!("ADV"), 1),
            (20263, Policy::Label(l)) if l == symbol_short!("SECOND") => {
                Resolution::Ready(43, l, 2)
            }
            (20254, _) => Resolution::Unavailable,
            (20202, _) => Resolution::Ready(-329, symbol_short!("ADV"), 1),
            (20203, _) => Resolution::Ready(382, symbol_short!("ADV"), 1),
            (20264, _) if env.ledger().timestamp() > FALLBACK => {
                Resolution::Ready(50, symbol_short!("ADV"), 1)
            }
            _ => Resolution::Pending,
        }
    }
}

struct Setup {
    env: Env,
    oracle: Address,
    token: Address,
    issuer: Address,
    holder: Address,
}

fn setup() -> Setup {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(FALLBACK - 1);
    let asset = env.register_stellar_asset_contract_v2(Address::generate(&env));
    asset.issuer().set_flag(IssuerFlags::RevocableFlag);
    let token = asset.address();
    let issuer = Address::generate(&env);
    StellarAssetClient::new(&env, &token).mint(&issuer, &FUNDS);
    Setup {
        oracle: env.register(MockOracle, (1u32,)),
        holder: Address::generate(&env),
        env,
        token,
        issuer,
    }
}

impl Setup {
    fn terms(&self, period: u32, policy: Policy) -> Terms {
        Terms {
            oracle: self.oracle.clone(),
            period,
            policy,
            base_bps: 100,
            cap_bps: 1_000,
            principal: PRINCIPAL,
            token: self.token.clone(),
            issuer: self.issuer.clone(),
            holder: self.holder.clone(),
            fallback_at: FALLBACK,
        }
    }

    fn issue(&self, terms: Terms) -> NoteContractClient<'_> {
        NoteContractClient::new(&self.env, &self.env.register(NoteContract, (terms,)))
    }

    /// Freezes an account, or thaws it. Stands for every account that can't take
    /// the token, such as one that has lowered the limit of its trustline.
    fn freeze(&self, a: &Address, frozen: bool) {
        StellarAssetClient::new(&self.env, &self.token).set_authorized(a, &!frozen);
    }

    fn balance(&self, a: &Address) -> i128 {
        TokenClient::new(&self.env, &self.token).balance(a)
    }
}

fn second() -> Policy {
    Policy::Label(symbol_short!("SECOND"))
}

#[test]
fn the_policy_fixed_at_issue_decides_the_coupon() {
    let s = setup();
    let first = s.issue(s.terms(20263, Policy::FirstPrint));
    let revised = s.issue(s.terms(20263, second()));
    assert_eq!(first.coupon_bps(), 440);
    assert_eq!(revised.coupon_bps(), 530);
    assert_eq!(first.pay(), 440_000_000); // 44 XLM
    assert_eq!(revised.pay(), 530_000_000); // 53 XLM
    assert_eq!(s.balance(&s.holder), 970_000_000);
    assert_eq!(s.balance(&s.issuer), FUNDS - 970_000_000);
}

#[test]
fn issue_takes_the_largest_coupon_from_the_issuer() {
    let s = setup();
    let terms = s.terms(20263, Policy::FirstPrint);
    let note = s.issue(terms.clone());
    assert_eq!(s.balance(&note.address), 1_000_000_000); // 10% of 1,000 XLM
    assert_eq!(s.balance(&s.issuer), FUNDS - 1_000_000_000);
    assert_eq!(note.terms(), terms);
    assert_eq!(note.payout(), None);
}

/// Deployed through the deployer, because `register` mocks a constructor's authorization.
#[test]
fn the_issuer_signs_for_the_money_whoever_deploys() {
    let s = setup();
    s.env.mock_all_auths_allowing_non_root_auth();
    let terms = s.terms(20263, Policy::FirstPrint);
    let deployer = Address::generate(&s.env);
    let note = s
        .env
        .deployer()
        .with_address(deployer, BytesN::from_array(&s.env, &[7; 32]))
        .deploy_contract(
            ContractExecutable::Wasm(s.env.upload(NoteContract)),
            (terms.clone(),),
        );
    let signed = AuthorizedInvocation {
        function: AuthorizedFunction::Contract((
            note.clone(),
            Symbol::new(&s.env, "__constructor"),
            (terms,).into_val(&s.env),
        )),
        sub_invocations: std::vec![AuthorizedInvocation {
            function: AuthorizedFunction::Contract((
                s.token.clone(),
                symbol_short!("transfer"),
                (s.issuer.clone(), note, 1_000_000_000i128).into_val(&s.env),
            )),
            sub_invocations: std::vec![],
        }],
    };
    assert!(s.env.auths().contains(&(s.issuer.clone(), signed)));
}

#[test]
fn pay_runs_once_empties_the_note_and_emits() {
    let s = setup();
    let note = s.issue(s.terms(20263, Policy::FirstPrint));
    s.env.set_auths(&[]); // anyone may call it
    note.pay();
    let ev = Fixed {
        holder: s.holder.clone(),
        coupon_bps: 440,
        amount: 440_000_000,
    };
    assert_eq!(
        s.env.events().all().filter_by_contract(&note.address),
        std::vec![ev.to_xdr(&s.env, &note.address)]
    );
    assert_eq!(s.balance(&note.address), 0);
    let done = Payout {
        coupon: 440_000_000,
        holder_held: 0,
        issuer_held: 0,
    };
    assert_eq!(note.payout(), Some(done));
    assert_eq!(note.try_pay(), Err(Ok(Error::AlreadyPaid)));
    assert_eq!(s.balance(&s.holder), 440_000_000);
}

#[test]
fn a_side_that_cannot_take_its_money_does_not_hold_up_the_other() {
    let (coupon, rest) = (440_000_000, 560_000_000);
    for holder_is_stuck in [true, false] {
        let s = setup();
        let note = s.issue(s.terms(20263, Policy::FirstPrint));
        let (stuck, other, held) = if holder_is_stuck {
            (&s.holder, &s.issuer, (coupon, 0))
        } else {
            (&s.issuer, &s.holder, (0, rest))
        };
        let before = (s.balance(stuck), s.balance(other));
        s.freeze(stuck, true);
        // The second call finds the account as frozen as the first one did.
        for _ in 0..2 {
            assert_eq!(note.pay(), coupon);
            let left = note.payout().unwrap();
            assert_eq!((left.holder_held, left.issuer_held), held);
            let got = (s.balance(stuck) - before.0, s.balance(other) - before.1);
            assert_eq!(got, (0, coupon + rest - held.0 - held.1));
        }
        s.freeze(stuck, false);
        assert_eq!(note.pay(), coupon);
        assert_eq!(s.balance(stuck) - before.0, held.0 + held.1);
        assert_eq!(note.try_pay(), Err(Ok(Error::AlreadyPaid)));
    }
}

/// Equal shares, so that a sum of zero can't be mistaken for a difference of zero.
#[test]
fn two_sides_that_cannot_take_their_money_both_get_it_later() {
    let s = setup();
    let mut terms = s.terms(20263, Policy::FirstPrint);
    terms.base_bps = 160; // 1.6% and 3.4% make half of the cap
    let note = s.issue(terms);
    let freeze_both = |frozen| {
        for side in [&s.holder, &s.issuer] {
            s.freeze(side, frozen);
        }
    };
    freeze_both(true);
    let held = note.pay();
    let left = note.payout().unwrap();
    assert_eq!((left.holder_held, left.issuer_held), (held, held));
    freeze_both(false);
    assert_eq!(note.pay(), 500_000_000);
    assert_eq!(s.balance(&s.holder), 500_000_000);
    assert_eq!(s.balance(&s.issuer), FUNDS - 500_000_000);
}

#[test]
fn a_share_that_waits_keeps_the_coupon_that_was_fixed() {
    let s = setup();
    let note = s.issue(s.terms(20264, Policy::FirstPrint));
    s.env.ledger().set_timestamp(FALLBACK);
    s.freeze(&s.holder, true);
    assert_eq!(note.pay(), 100_000_000); // the base coupon
    s.env.ledger().set_timestamp(FALLBACK + 1);
    s.freeze(&s.holder, false);
    assert_eq!(note.pay(), 100_000_000); // the answer is 5.0% by now
    assert_eq!(s.balance(&s.holder), 100_000_000);
    // The coupon was fixed once, so the note says so once.
    let events = s.env.events().all().filter_by_contract(&note.address);
    assert_eq!(events, std::vec![]);
}

#[test]
fn a_contraction_pays_nothing_and_a_boom_pays_the_cap() {
    let s = setup();
    assert_eq!(s.issue(s.terms(20202, Policy::FirstPrint)).pay(), 0);
    // One transfer, back to the issuer. The holder isn't sent a zero.
    let transfers = s.env.events().all().filter_by_contract(&s.token);
    assert_eq!(transfers.events().len(), 1);
    assert_eq!(s.balance(&s.issuer), FUNDS);
    let boom = s.issue(s.terms(20203, Policy::FirstPrint));
    assert_eq!(boom.coupon_bps(), 1_000);
    assert_eq!(boom.pay(), 1_000_000_000);
    assert_eq!(s.balance(&boom.address), 0);
}

#[test]
fn a_missing_estimate_waits_and_then_pays_the_base_coupon() {
    let s = setup();
    let note = s.issue(s.terms(20263, Policy::Label(symbol_short!("THIRD"))));
    assert_eq!(note.try_coupon_bps(), Err(Ok(Error::NotFinalYet)));
    assert_eq!(note.try_pay(), Err(Ok(Error::NotFinalYet)));
    s.env.ledger().set_timestamp(FALLBACK);
    assert_eq!(note.pay(), 100_000_000);
}

#[test]
fn a_cancelled_estimate_pays_the_base_coupon_at_once() {
    let s = setup();
    assert_eq!(
        s.issue(s.terms(20254, Policy::FirstPrint)).pay(),
        100_000_000
    );
}

#[test]
fn every_question_keeps_the_note_alive() {
    let s = setup();
    let note = s.issue(s.terms(20263, Policy::FirstPrint));
    let instance = || s.env.storage().instance().get_ttl();
    let left = || s.env.as_contract(&note.address, instance);
    check_renewal(&s.env, left, || _ = note.coupon_bps());
}

#[test]
#[should_panic(expected = "label not allowed")]
fn a_policy_the_oracle_rejects_cannot_be_issued() {
    let s = setup();
    s.issue(s.terms(20263, Policy::Label(symbol_short!("FOURTH"))));
}

/// The usual terms with this change must fail with `InvalidTerms`.
fn assert_invalid(change: fn(&Setup, &mut Terms)) {
    let r = std::panic::catch_unwind(|| {
        let s = setup();
        let mut t = s.terms(20263, Policy::FirstPrint);
        change(&s, &mut t);
        s.issue(t);
    });
    let msg = *r.unwrap_err().downcast::<std::string::String>().unwrap();
    assert!(msg.contains("Error(Contract, #1)"), "{msg}");
}

#[test]
fn invalid_terms_cannot_be_issued() {
    assert_invalid(|_, t| t.principal = 0);
    assert_invalid(|_, t| t.base_bps = -1);
    assert_invalid(|_, t| t.cap_bps = t.base_bps - 1);
    assert_invalid(|_, t| t.cap_bps = 10_001);
}

#[test]
fn a_base_of_zero_and_a_cap_of_the_whole_principal_are_valid() {
    let s = setup();
    let mut terms = s.terms(20263, Policy::FirstPrint);
    (terms.base_bps, terms.cap_bps) = (0, 10_000);
    assert_eq!(s.issue(terms).pay(), 340_000_000);
}

/// Otherwise anyone could fix the base coupon while the estimate is pending.
#[test]
fn a_fallback_that_has_passed_cannot_be_issued() {
    assert_invalid(|s, t| t.fallback_at = s.env.ledger().timestamp());
}

/// `coupon` counts one unit as 10 basis points.
#[test]
fn a_series_on_another_scale_cannot_be_issued() {
    assert_invalid(|s, t| t.oracle = s.env.register(MockOracle, (0u32,)));
    assert_invalid(|s, t| t.oracle = s.env.register(MockOracle, (2u32,)));
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(64))]

    /// Whatever the terms, and whoever can't take its money at first, the holder
    /// and the issuer together get back exactly what the issuer paid in.
    #[test]
    fn nothing_is_created_or_stuck(
        principal in 1i128..=FUNDS,
        cap_bps in 0i128..=10_000,
        base in 0i128..=10_000,
        period in prop::sample::select(std::vec![20263u32, 20254, 20202, 20203]),
        frozen in prop::array::uniform2(any::<bool>()),
    ) {
        let s = setup();
        let mut t = s.terms(period, Policy::FirstPrint);
        t.principal = principal;
        t.cap_bps = cap_bps;
        t.base_bps = base.min(cap_bps);
        let note = s.issue(t);
        let reserve = s.balance(&note.address);
        s.freeze(&s.holder, frozen[0]);
        s.freeze(&s.issuer, frozen[1]);
        let paid = note.pay();
        prop_assert!((0..=reserve).contains(&paid));
        let left = note.payout().unwrap();
        prop_assert!(frozen[0] || left.holder_held == 0);
        prop_assert!(frozen[1] || left.issuer_held == 0);
        prop_assert_eq!(s.balance(&note.address), left.holder_held + left.issuer_held);
        s.freeze(&s.holder, false);
        s.freeze(&s.issuer, false);
        if left.holder_held + left.issuer_held > 0 {
            prop_assert_eq!(note.pay(), paid);
        }
        prop_assert_eq!(note.try_pay(), Err(Ok(Error::AlreadyPaid)));
        prop_assert_eq!(s.balance(&note.address), 0);
        prop_assert_eq!(s.balance(&s.holder), paid);
        prop_assert_eq!(s.balance(&s.issuer), FUNDS - paid);
    }
}

/// Unlike the mock, the oracle wants two signatures on every estimate, and
/// answers only when nobody can challenge it any more.
#[test]
fn with_the_real_oracle_each_note_pays_once_its_estimate_is_final() {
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

    let [first, revised] = [Policy::FirstPrint, second()].map(|policy| {
        let mut t = s.terms(20263, policy);
        t.oracle = oracle.address.clone();
        t.fallback_at = FALLBACK + 10 * window;
        s.issue(t)
    });
    propose("ADV", 34, 1);
    assert_eq!(first.try_pay(), Err(Ok(Error::NotFinalYet)));
    env.ledger().set_timestamp(FALLBACK + window);
    assert_eq!(first.pay(), 440_000_000); // 44 XLM
    propose("SECOND", 43, 2);
    assert_eq!(revised.try_pay(), Err(Ok(Error::NotFinalYet)));
    env.ledger().set_timestamp(FALLBACK + 2 * window);
    assert_eq!(revised.pay(), 530_000_000); // 53 XLM
}
