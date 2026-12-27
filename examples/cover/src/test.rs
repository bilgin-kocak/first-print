//! Cover tests: every error, every outcome for one and for two later versions,
//! who signs, who gets paid what, one run on the oracle contract itself, and
//! the property that no money is created, stuck or taken from another offer.
extern crate std;

use super::{first_print::SeriesConfig, *};
use fp_testkit::{attested, check_renewal, pubkeys, test_key, Claim, SigningKey};
use proptest::prelude::*;
use soroban_sdk::{
    contract, contractimpl, symbol_short,
    testutils::{
        storage::{Instance as _, Persistent as _},
        Address as _, AuthorizedFunction, AuthorizedInvocation, Events as _, IssuerFlags,
        Ledger as _,
    },
    token::{StellarAssetClient, TokenClient},
    vec, Event,
};

const CLOSE: u64 = 1_800_000_000;
const FALLBACK: u64 = CLOSE + 1_000;
const XLM: i128 = 10_000_000;
const LIMIT: i128 = 1_000 * XLM;
const FUNDS: i128 = 10 * LIMIT;
const JOBS: Symbol = symbol_short!("JOBS");

/// Answers `FirstPrint`, `REV1` and `REV2` with whatever the test set.
#[contract]
struct MockOracle;

#[contractimpl]
impl MockOracle {
    pub fn series(env: Env, id: Symbol) -> SeriesConfig {
        assert_eq!(id, JOBS);
        SeriesConfig {
            unit: symbol_short!("thousands"),
            scale: 0,
            labels: Vec::new(&env),
        }
    }

    pub fn set(env: Env, answers: Vec<Resolution>) {
        env.storage().instance().set(&symbol_short!("a"), &answers);
    }

    pub fn resolve(env: Env, series: Symbol, period: u32, policy: Policy) -> Resolution {
        assert_eq!((series, period), (JOBS, 202506));
        let answers: Vec<Resolution> = env
            .storage()
            .instance()
            .get(&symbol_short!("a"))
            .unwrap_or(vec![&env]);
        let i = match policy {
            Policy::FirstPrint => 0,
            Policy::Label(l) if l == symbol_short!("REV1") => 1,
            Policy::Label(l) if l == symbol_short!("REV2") => 2,
            _ => panic!("label not allowed"),
        };
        answers.get(i).unwrap_or(Resolution::Pending)
    }
}

struct Setup {
    env: Env,
    covers: CoverContractClient<'static>,
    oracle: Address,
    token: Address,
    writer: Address,
    ann: Address,
    bob: Address,
}

fn setup() -> Setup {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(CLOSE - 100);
    let asset = env.register_stellar_asset_contract_v2(Address::generate(&env));
    asset.issuer().set_flag(IssuerFlags::RevocableFlag);
    let token = asset.address();
    let [writer, ann, bob] = [(); 3].map(|_| Address::generate(&env));
    for a in [&writer, &ann, &bob] {
        StellarAssetClient::new(&env, &token).mint(a, &FUNDS);
    }
    Setup {
        covers: CoverContractClient::new(&env, &env.register(CoverContract, ())),
        oracle: env.register(MockOracle, ()),
        env,
        token,
        writer,
        ann,
        bob,
    }
}

fn ready(value: i128) -> Resolution {
    Resolution::Ready(value, symbol_short!("X"), 1)
}

fn rev(n: &str, env: &Env) -> Policy {
    Policy::Label(Symbol::new(env, n))
}

impl Setup {
    /// "Did the US add more than 100,000 jobs in June 2025?", at 20%.
    fn terms(&self) -> Terms {
        Terms {
            oracle: self.oracle.clone(),
            series: JOBS,
            period: 202506,
            cmp: Cmp::Gt,
            threshold: 100,
            scale: 0,
            paid_on: Policy::FirstPrint,
            later: vec![&self.env, rev("REV1", &self.env), rev("REV2", &self.env)],
            writer: self.writer.clone(),
            token: self.token.clone(),
            limit: LIMIT,
            price_bps: 2_000,
            sales_close_at: CLOSE,
            fallback_at: FALLBACK,
        }
    }

    fn answer(&self, answers: &[Resolution]) {
        let answers = Vec::from_slice(&self.env, answers);
        MockOracleClient::new(&self.env, &self.oracle).set(&answers);
    }

    fn at(&self, time: u64) {
        self.env.ledger().set_timestamp(time);
    }

    fn balance(&self, a: &Address) -> i128 {
        TokenClient::new(&self.env, &self.token).balance(a)
    }

    /// What an account has won or lost so far.
    fn gain(&self, a: &Address) -> i128 {
        self.balance(a) - FUNDS
    }

    /// An offer on which Ann has bought 100 and Bob 50, past the close.
    fn sold(&self) -> u64 {
        let id = self.covers.open(&self.terms());
        self.covers.buy(&self.ann, &id, &(100 * XLM));
        self.covers.buy(&self.bob, &id, &(50 * XLM));
        self.at(CLOSE);
        id
    }
}

#[test]
fn a_changed_answer_pays_the_cover_in_full() {
    let s = setup();
    let id = s.sold();
    s.answer(&[ready(147), ready(14), ready(-13)]); // June 2025
    assert_eq!(s.covers.settle(&id), Outcome::Changed);
    assert_eq!(s.covers.pay_buyer(&id, &s.ann), 100 * XLM);
    assert_eq!(s.covers.pay_buyer(&id, &s.bob), 50 * XLM);
    assert_eq!(s.covers.pay_writer(&id), (1_000 - 150 + 30) * XLM);
    assert_eq!(s.gain(&s.ann), 80 * XLM);
    assert_eq!(s.gain(&s.bob), 40 * XLM);
    assert_eq!(s.gain(&s.writer), -120 * XLM);
    assert_eq!(s.balance(&s.covers.address), 0);
}

#[test]
fn an_answer_that_stands_leaves_the_price_with_the_writer() {
    let s = setup();
    let id = s.sold();
    s.answer(&[ready(147), ready(120), ready(101)]);
    assert_eq!(s.covers.settle(&id), Outcome::Stood);
    let nothing = Err(Ok(Error::NothingToPay));
    assert_eq!(s.covers.try_pay_buyer(&id, &s.ann), nothing);
    assert_eq!(s.covers.pay_writer(&id), 1_030 * XLM);
    assert_eq!(s.gain(&s.ann), -20 * XLM);
    assert_eq!(s.gain(&s.writer), 30 * XLM);
}

#[test]
fn a_missing_version_returns_the_money_to_everyone() {
    let s = setup();
    let id = s.sold();
    s.answer(&[ready(147), Resolution::Unavailable, ready(120)]);
    assert_eq!(s.covers.settle(&id), Outcome::Refund);
    assert_eq!(s.covers.pay_buyer(&id, &s.ann), 20 * XLM);
    assert_eq!(s.covers.pay_buyer(&id, &s.bob), 10 * XLM);
    assert_eq!(s.covers.pay_writer(&id), LIMIT);
    for a in [&s.writer, &s.ann, &s.bob] {
        assert_eq!(s.gain(a), 0);
    }
}

#[test]
fn every_combination_of_answers() {
    use Outcome::{Changed, Refund, Stood};
    let (yes, no) = (ready(101), ready(100));
    let (pending, cancelled) = (Resolution::Pending, Resolution::Unavailable);
    // Before the fallback, Open stands for NotFinalYet. After it, a pending
    // version counts as missing.
    for (answers, before, after) in [
        ([&yes, &yes, &yes], Stood, Stood),
        ([&no, &no, &no], Stood, Stood),
        ([&yes, &no, &yes], Changed, Changed),
        ([&yes, &yes, &no], Changed, Changed),
        ([&no, &yes, &no], Changed, Changed),
        ([&yes, &no, &pending], Changed, Changed),
        ([&yes, &pending, &no], Changed, Changed),
        ([&yes, &cancelled, &no], Changed, Changed),
        ([&yes, &yes, &pending], Outcome::Open, Refund),
        ([&yes, &pending, &yes], Outcome::Open, Refund),
        ([&yes, &cancelled, &pending], Outcome::Open, Refund),
        ([&yes, &pending, &cancelled], Outcome::Open, Refund),
        ([&yes, &cancelled, &yes], Refund, Refund),
        ([&yes, &yes, &cancelled], Refund, Refund),
        ([&pending, &no, &yes], Outcome::Open, Refund),
        ([&cancelled, &no, &yes], Refund, Refund),
    ] {
        for (time, expected) in [(FALLBACK - 1, before), (FALLBACK, after)] {
            let s = setup();
            let id = s.covers.open(&s.terms());
            s.answer(&answers.map(Clone::clone));
            s.at(time);
            let got = s.covers.try_settle(&id);
            if expected == Outcome::Open {
                assert_eq!(got, Err(Ok(Error::NotFinalYet)), "{answers:?} at {time}");
            } else {
                assert_eq!(got, Ok(Ok(expected)), "{answers:?} at {time}");
            }
        }
    }
}

#[test]
fn above_and_at_least_differ_on_the_line_itself() {
    for (cmp, outcome) in [(Cmp::Gt, Outcome::Changed), (Cmp::Gte, Outcome::Stood)] {
        let s = setup();
        s.answer(&[ready(147), ready(100), ready(101)]);
        let mut t = s.terms();
        t.cmp = cmp;
        let id = s.covers.open(&t);
        s.at(CLOSE);
        assert_eq!(s.covers.settle(&id), outcome);
    }
}

#[test]
fn a_buyer_can_buy_more_and_is_paid_once() {
    let s = setup();
    let id = s.covers.open(&s.terms());
    assert_eq!(s.covers.buy(&s.ann, &id, &(100 * XLM)), 20 * XLM);
    assert_eq!(s.covers.buy(&s.ann, &id, &(30 * XLM)), 6 * XLM);
    let bought = Cover {
        amount: 130 * XLM,
        premium: 26 * XLM,
        paid: false,
    };
    assert_eq!(s.covers.cover(&id, &s.ann), bought);
    let offer = s.covers.offer(&id);
    assert_eq!((offer.sold, offer.premiums), (130 * XLM, 26 * XLM));
    s.answer(&[ready(147), ready(14)]);
    s.at(CLOSE);
    s.covers.settle(&id);
    // Anyone may call these, and the money goes where it belongs.
    s.env.set_auths(&[]);
    assert_eq!(s.covers.pay_buyer(&id, &s.ann), 130 * XLM);
    assert_eq!(s.covers.pay_writer(&id), (1_000 - 130 + 26) * XLM);
    let nothing = Ok(Error::NothingToPay);
    assert_eq!(s.covers.try_pay_buyer(&id, &s.ann), Err(nothing));
    assert_eq!(s.covers.try_pay_buyer(&id, &s.bob), Err(nothing));
    assert_eq!(s.covers.try_pay_writer(&id).unwrap_err(), nothing);
    assert_eq!(s.gain(&s.ann), 104 * XLM);
    assert!(s.covers.cover(&id, &s.ann).paid);
    assert!(s.covers.offer(&id).writer_paid);
}

#[test]
fn the_price_is_rounded_up() {
    let s = setup();
    let mut t = s.terms();
    t.price_bps = 1;
    let id = s.covers.open(&t);
    for (amount, premium) in [(1, 1), (9_999, 1), (10_000, 1), (10_001, 2)] {
        assert_eq!(s.covers.buy(&s.ann, &id, &amount), premium);
    }
}

#[test]
fn an_offer_sells_no_more_than_its_limit() {
    let s = setup();
    let id = s.covers.open(&s.terms());
    s.covers.buy(&s.ann, &id, &(LIMIT - 1));
    assert_eq!(s.covers.try_buy(&s.bob, &id, &2), Err(Ok(Error::SoldOut)));
    s.covers.buy(&s.bob, &id, &1);
    assert_eq!(s.covers.try_buy(&s.bob, &id, &1), Err(Ok(Error::SoldOut)));
}

#[test]
fn no_cover_for_nothing_or_less() {
    let s = setup();
    let id = s.covers.open(&s.terms());
    for amount in [0, -1] {
        let refused = s.covers.try_buy(&s.ann, &id, &amount);
        assert_eq!(refused, Err(Ok(Error::InvalidAmount)));
    }
}

#[test]
fn nobody_buys_once_sales_are_closed() {
    let s = setup();
    let id = s.covers.open(&s.terms());
    s.at(CLOSE - 1);
    s.covers.buy(&s.ann, &id, &XLM);
    s.at(CLOSE);
    let closed = Err(Ok(Error::SalesClosed));
    assert_eq!(s.covers.try_buy(&s.ann, &id, &XLM), closed);
}

/// A sold-out offer settles before its sales close.
#[test]
fn nobody_buys_from_a_settled_offer() {
    let s = setup();
    s.answer(&[ready(147), ready(14)]);
    let id = s.covers.open(&s.terms());
    s.covers.buy(&s.ann, &id, &LIMIT);
    s.covers.settle(&id);
    let closed = Err(Ok(Error::SalesClosed));
    assert_eq!(s.covers.try_buy(&s.ann, &id, &XLM), closed);
}

#[test]
fn it_settles_when_sales_close_or_everything_is_sold() {
    let s = setup();
    s.answer(&[ready(147), ready(14)]);
    let id = s.covers.open(&s.terms());
    s.covers.buy(&s.ann, &id, &(LIMIT - 1));
    s.at(CLOSE - 1);
    assert_eq!(s.covers.try_settle(&id), Err(Ok(Error::SalesOpen)));
    s.covers.buy(&s.ann, &id, &1);
    assert_eq!(s.covers.settle(&id), Outcome::Changed);
    assert_eq!(s.covers.try_settle(&id), Err(Ok(Error::AlreadySettled)));
    let unsold = s.covers.open(&s.terms());
    s.at(CLOSE);
    assert_eq!(s.covers.settle(&unsold), Outcome::Changed);
}

#[test]
fn nothing_is_paid_before_it_settles() {
    let s = setup();
    let id = s.sold();
    let open = Err(Ok(Error::NotSettled));
    assert_eq!(s.covers.try_pay_buyer(&id, &s.ann), open);
    assert_eq!(s.covers.try_pay_writer(&id), open);
}

#[test]
fn an_offer_that_was_never_opened_is_unknown() {
    let s = setup();
    assert_eq!(s.covers.open(&s.terms()), 0);
    assert_eq!(s.covers.open(&s.terms()), 1);
    let unknown = Error::OfferUnknown;
    assert_eq!(s.covers.try_offer(&2), Err(Ok(unknown)));
    assert_eq!(s.covers.try_buy(&s.ann, &2, &XLM), Err(Ok(unknown)));
    assert_eq!(s.covers.try_settle(&2), Err(Ok(unknown)));
    assert_eq!(s.covers.try_pay_buyer(&2, &s.ann), Err(Ok(unknown)));
    assert_eq!(s.covers.try_pay_writer(&2), Err(Ok(unknown)));
    assert_eq!(s.covers.cover(&2, &s.ann), Cover::default());
}

#[test]
fn invalid_terms_cannot_be_opened() {
    let broken: [fn(&mut Terms); 9] = [
        |t| t.limit = 0,
        |t| t.price_bps = 0,
        |t| t.price_bps = 10_000,
        |t| t.later = Vec::new(t.later.env()),
        |t| t.later.push_back(Policy::FirstPrint),
        |t| t.sales_close_at = CLOSE - 100, // now
        |t| t.fallback_at = CLOSE - 1,
        |t| t.scale = 1,
        |t| t.limit = -1,
    ];
    let s = setup();
    for change in broken {
        let mut t = s.terms();
        change(&mut t);
        assert_eq!(s.covers.try_open(&t), Err(Ok(Error::InvalidTerms)));
    }
    let mut t = s.terms();
    t.fallback_at = t.sales_close_at;
    t.price_bps = 9_999;
    s.covers.open(&t);
}

#[test]
fn a_policy_the_oracle_rejects_cannot_be_covered() {
    let s = setup();
    let wrong = rev("REV3", &s.env);
    let mut t = s.terms();
    t.paid_on = wrong.clone();
    assert!(s.covers.try_open(&t).is_err());
    let mut t = s.terms();
    t.later.push_back(wrong);
    assert!(s.covers.try_open(&t).is_err());
    assert_eq!(s.gain(&s.writer), 0);
}

#[test]
fn the_writer_and_the_buyer_sign_what_they_pay() {
    let s = setup();
    let here = s.covers.address.clone();
    let signed = |who: &Address, name: &str, args: Vec<Val>, amount: i128| {
        let transfer = AuthorizedFunction::Contract((
            s.token.clone(),
            symbol_short!("transfer"),
            (who.clone(), here.clone(), amount).into_val(&s.env),
        ));
        let call = AuthorizedFunction::Contract((here.clone(), Symbol::new(&s.env, name), args));
        let invocation = AuthorizedInvocation {
            function: call,
            sub_invocations: std::vec![AuthorizedInvocation {
                function: transfer,
                sub_invocations: std::vec![],
            }],
        };
        [(who.clone(), invocation)]
    };
    let terms = s.terms();
    let id = s.covers.open(&terms);
    let open = signed(&s.writer, "open", (terms.clone(),).into_val(&s.env), LIMIT);
    assert_eq!(s.env.auths(), open);
    s.covers.buy(&s.ann, &id, &(100 * XLM));
    let args = (s.ann.clone(), id, 100 * XLM).into_val(&s.env);
    assert_eq!(s.env.auths(), signed(&s.ann, "buy", args, 20 * XLM));
    assert_eq!(s.balance(&here), LIMIT + 20 * XLM);
}

#[test]
fn every_change_emits() {
    let s = setup();
    let here = &s.covers.address;
    let said = |event: soroban_sdk::xdr::ContractEvent| {
        let events = s.env.events().all().filter_by_contract(here);
        assert_eq!(events, std::vec![event]);
    };
    s.answer(&[ready(147), ready(14)]);
    let id = s.covers.open(&s.terms());
    let (writer, buyer) = (s.writer.clone(), s.ann.clone());
    let opened = Opened {
        id,
        writer: writer.clone(),
        limit: LIMIT,
        price_bps: 2_000,
    };
    said(opened.to_xdr(&s.env, here));
    s.covers.buy(&s.ann, &id, &LIMIT);
    let bought = Bought {
        id,
        buyer: buyer.clone(),
        amount: LIMIT,
        premium: LIMIT / 5,
    };
    said(bought.to_xdr(&s.env, here));
    let outcome = s.covers.settle(&id);
    said(Settled { id, outcome }.to_xdr(&s.env, here));
    let amount = s.covers.pay_buyer(&id, &buyer);
    let to = buyer;
    said(Paid { id, to, amount }.to_xdr(&s.env, here));
    let amount = s.covers.pay_writer(&id);
    let to = writer;
    said(Paid { id, to, amount }.to_xdr(&s.env, here));
}

#[test]
fn a_buyer_who_cannot_take_the_money_holds_up_nobody() {
    let s = setup();
    let id = s.sold();
    s.answer(&[ready(147), ready(14)]);
    s.covers.settle(&id);
    let asset = StellarAssetClient::new(&s.env, &s.token);
    asset.set_authorized(&s.ann, &false);
    assert!(s.covers.try_pay_buyer(&id, &s.ann).is_err());
    s.covers.pay_buyer(&id, &s.bob);
    s.covers.pay_writer(&id);
    asset.set_authorized(&s.ann, &true);
    assert_eq!(s.covers.pay_buyer(&id, &s.ann), 100 * XLM);
    assert_eq!(s.balance(&s.covers.address), 0);
}

#[test]
fn a_purchase_keeps_the_offer_and_the_cover_alive() {
    let s = setup();
    let id = s.covers.open(&s.terms());
    s.covers.buy(&s.ann, &id, &XLM);
    let buy = || _ = s.covers.buy(&s.ann, &id, &XLM);
    let left = |key: DataKey| {
        let ttl = || s.env.storage().persistent().get_ttl(&key);
        s.env.as_contract(&s.covers.address, ttl)
    };
    let instance = || s.env.storage().instance().get_ttl();
    check_renewal(&s.env, || left(DataKey::Offer(id)), buy);
    check_renewal(&s.env, || left(DataKey::Cover(id, s.ann.clone())), buy);
    let here = &s.covers.address;
    check_renewal(&s.env, || s.env.as_contract(here, instance), buy);
}

/// June 2025 on the oracle contract itself, which wants two signatures on every
/// figure and answers only when nobody can challenge it any more.
#[test]
fn with_the_real_oracle_cover_pays_once_the_revision_is_final() {
    use fp_oracle::{Oracle, OracleClient};
    let s = setup();
    let env = &s.env;
    let keys: std::vec::Vec<SigningKey> = (0..3).map(test_key).collect();
    let window = 100u64;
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
    let jobs = Symbol::new(env, "US_PAYEMS_CHG");
    let labels = vec![env, symbol_short!("FIRST"), symbol_short!("REV1")];
    oracle.register_series(&jobs, &symbol_short!("thousands"), &0, &labels);
    let propose = |label: &str, value: i128, doc: u8| {
        let v = attested(env, label, value, env.ledger().timestamp() - 10, doc);
        let claim = Claim {
            oracle: &oracle.address,
            series: &jobs,
            period: 202506,
            attempt: 0,
            input: &v,
        };
        oracle.propose(&jobs, &202506, &v, &claim.sign(env, &keys, &[0, 1]));
    };

    let mut t = s.terms();
    t.oracle = oracle.address.clone();
    t.series = jobs.clone();
    t.later = vec![env, rev("REV1", env)];
    let id = s.covers.open(&t);
    s.covers.buy(&s.ann, &id, &(100 * XLM));
    s.at(CLOSE);
    propose("FIRST", 147, 1);
    s.at(CLOSE + window);
    propose("REV1", 14, 2);
    assert_eq!(s.covers.try_settle(&id), Err(Ok(Error::NotFinalYet)));
    s.at(CLOSE + 2 * window);
    assert_eq!(s.covers.settle(&id), Outcome::Changed);
    assert_eq!(s.covers.pay_buyer(&id, &s.ann), 100 * XLM);
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(64))]

    /// Whatever is sold at whatever price and however it ends, an offer pays
    /// out exactly what came in, and leaves the money of another one alone.
    #[test]
    fn nothing_is_created_stuck_or_taken_from_another_offer(
        limit in 1i128..=LIMIT,
        price_bps in 1i128..BPS,
        shares in prop::array::uniform2(0i128..=100),
        values in prop::array::uniform3(-300i128..=300),
        cancelled in any::<bool>(),
    ) {
        let s = setup();
        let other = s.covers.open(&s.terms());
        let mut t = s.terms();
        t.limit = limit;
        t.price_bps = price_bps;
        let id = s.covers.open(&t);
        let mut covered = std::vec::Vec::new();
        for (who, share) in [(&s.ann, shares[0]), (&s.bob, shares[1])] {
            let amount = limit * share / 200;
            if amount > 0 {
                let premium = s.covers.buy(who, &id, &amount);
                prop_assert!(premium * BPS >= amount * price_bps && premium <= amount);
                covered.push((who, amount, premium));
            }
        }
        let mut answers = values.map(ready);
        if cancelled {
            answers[2] = Resolution::Unavailable;
        }
        s.answer(&answers);
        s.at(CLOSE);
        let yes = values.map(|v| v > 100);
        let outcome = s.covers.settle(&id);
        prop_assert_eq!(outcome, if yes[1] != yes[0] || (!cancelled && yes[2] != yes[0]) {
            Outcome::Changed
        } else if cancelled {
            Outcome::Refund
        } else {
            Outcome::Stood
        });
        for (who, amount, premium) in covered {
            let gain = match outcome {
                Outcome::Changed => amount - premium,
                Outcome::Refund => 0,
                _ => -premium,
            };
            let paid = s.covers.try_pay_buyer(&id, who);
            prop_assert_eq!(paid.is_ok(), outcome != Outcome::Stood);
            prop_assert_eq!(s.gain(who), gain);
        }
        s.covers.pay_writer(&id);
        let gains: i128 = [&s.ann, &s.bob, &s.writer].map(|a| s.gain(a)).iter().sum();
        prop_assert_eq!(gains, -LIMIT); // what the writer has in the other offer
        prop_assert_eq!(s.balance(&s.covers.address), LIMIT);
        s.covers.settle(&other);
        s.covers.pay_writer(&other);
        prop_assert_eq!(s.balance(&s.covers.address), 0);
    }
}
