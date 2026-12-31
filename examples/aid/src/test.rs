//! Aid tests: every error, what each figure does to its part, who signs, whose
//! money waits, one run on the oracle contract itself, and the property that no
//! money is created, stuck or taken from other aid.
extern crate std;

use super::{first_print::SeriesConfig, *};
use core::cell::Cell;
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

const LANDFALL: u64 = 1_800_000_000;
const FALLBACK: u64 = LANDFALL + 1_000;
const USDC: i128 = 10_000_000;
const HALF: i128 = 10 * USDC;
const FUNDS: i128 = 100_000 * USDC;
const STORM: Symbol = symbol_short!("STORM");
const PERIOD: u32 = 2015220;

/// Answers `FirstPrint` and `REPORT` with whatever the test set.
#[contract]
struct MockOracle;

#[contractimpl]
impl MockOracle {
    pub fn series(env: Env, id: Symbol) -> SeriesConfig {
        assert_eq!(id, STORM);
        SeriesConfig {
            unit: symbol_short!("mb"),
            scale: 0,
            labels: Vec::new(&env),
        }
    }

    pub fn set(env: Env, answers: Vec<Resolution>) {
        env.storage().instance().set(&symbol_short!("a"), &answers);
    }

    pub fn resolve(env: Env, series: Symbol, period: u32, policy: Policy) -> Resolution {
        assert_eq!((series, period), (STORM, PERIOD));
        let answers: Vec<Resolution> = env
            .storage()
            .instance()
            .get(&symbol_short!("a"))
            .unwrap_or(vec![&env]);
        let i = match policy {
            Policy::FirstPrint => 0,
            Policy::Label(l) if l == symbol_short!("REPORT") => 1,
            _ => panic!("label not allowed"),
        };
        answers.get(i).unwrap_or(Resolution::Pending)
    }
}

struct Setup {
    env: Env,
    aids: AidContractClient<'static>,
    oracle: Address,
    token: Address,
    fund: Address,
    ann: Address,
    bob: Address,
}

fn setup() -> Setup {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(LANDFALL);
    let asset = env.register_stellar_asset_contract_v2(Address::generate(&env));
    asset.issuer().set_flag(IssuerFlags::RevocableFlag);
    let token = asset.address();
    let [fund, ann, bob] = [(); 3].map(|_| Address::generate(&env));
    StellarAssetClient::new(&env, &token).mint(&fund, &FUNDS);
    Setup {
        aids: AidContractClient::new(&env, &env.register(AidContract, ())),
        oracle: env.register(MockOracle, ()),
        env,
        token,
        fund,
        ann,
        bob,
    }
}

fn mb(value: i128) -> Resolution {
    Resolution::Ready(value, symbol_short!("X"), 1)
}

const FIRST: Policy = Policy::FirstPrint;
const REPORT: Policy = Policy::Label(symbol_short!("REPORT"));

impl Setup {
    fn part(&self, on: &[Policy], threshold: i128, amount: i128) -> Part {
        Part {
            on: Vec::from_slice(&self.env, on),
            threshold,
            amount,
        }
    }

    /// The steps of Mexico's storm bond of 2012, but half is paid on the first
    /// figure: 10 USDC each at 932 mb or less in the bulletin, and 10 more at
    /// 920 mb or less in the final report.
    fn terms(&self) -> Terms {
        Terms {
            oracle: self.oracle.clone(),
            series: STORM,
            period: PERIOD,
            cmp: Cmp::Lte,
            scale: 0,
            parts: vec![
                &self.env,
                self.part(&[FIRST], 932, HALF),
                self.part(&[REPORT], 920, HALF),
            ],
            people: vec![&self.env, self.ann.clone(), self.bob.clone()],
            fund: self.fund.clone(),
            token: self.token.clone(),
            fallback_at: FALLBACK,
        }
    }

    fn answer(&self, answers: &[Resolution]) {
        let answers = Vec::from_slice(&self.env, answers);
        MockOracleClient::new(&self.env, &self.oracle).set(&answers);
    }

    /// Pays what is due, and says what became of the parts.
    fn pay(&self, id: u64) -> std::vec::Vec<Outcome> {
        self.aids.pay(&id).iter().collect()
    }

    fn at(&self, time: u64) {
        self.env.ledger().set_timestamp(time);
    }

    fn balance(&self, a: &Address) -> i128 {
        TokenClient::new(&self.env, &self.token).balance(a)
    }

    /// What Ann, Bob and the contract have, and what the fund has spent.
    fn money(&self) -> [i128; 4] {
        [
            self.balance(&self.ann),
            self.balance(&self.bob),
            self.balance(&self.aids.address),
            FUNDS - self.balance(&self.fund),
        ]
    }

    /// Whether an account can take the token.
    fn can_take(&self, a: &Address, yes: bool) {
        StellarAssetClient::new(&self.env, &self.token).set_authorized(a, &yes);
    }
}

use Outcome::{Paid, Returned, Waiting};

/// Hurricane Patricia, 2015: 920 mb that evening, 932 mb in the final report.
/// The bond waited for the report and then paid half. This pays the same half
/// on the bulletin.
#[test]
fn half_is_paid_that_evening_and_the_rest_goes_back_after_the_correction() {
    let s = setup();
    let id = s.aids.open(&s.terms());
    assert_eq!(s.money(), [0, 0, 4 * HALF, 4 * HALF]);
    s.answer(&[mb(920)]);
    assert_eq!(s.pay(id), [Paid, Waiting]);
    assert_eq!(s.money(), [HALF, HALF, 2 * HALF, 4 * HALF]);
    // Months pass before the report is out.
    assert_eq!(s.aids.try_pay(&id), Err(Ok(Error::NotFinalYet)));
    s.answer(&[mb(920), mb(932)]);
    assert_eq!(s.pay(id), [Paid, Returned]);
    assert_eq!(s.money(), [HALF, HALF, 0, 2 * HALF]);
    assert_eq!(s.aids.aid(&id).outcomes, vec![&s.env, Paid, Returned]);
    assert_eq!(s.aids.try_pay(&id), Err(Ok(Error::NothingLeft)));
}

/// Hurricane Melissa, 2025: 892 mb, then 897 mb. Nobody called the contract
/// before both were out, so one payment holds both parts.
#[test]
fn a_final_figure_that_confirms_the_first_pays_the_rest() {
    let s = setup();
    let id = s.aids.open(&s.terms());
    s.answer(&[mb(892), mb(897)]);
    assert_eq!(s.pay(id), [Paid, Paid]);
    assert_eq!(s.money(), [2 * HALF, 2 * HALF, 0, 4 * HALF]);
}

#[test]
fn each_part_has_its_own_line() {
    let cases = [
        ([932, 921], [Paid, Returned]),
        ([933, 920], [Returned, Paid]),
        ([933, 921], [Returned, Returned]),
    ];
    for (figures, then) in cases {
        let s = setup();
        let id = s.aids.open(&s.terms());
        s.answer(&figures.map(mb));
        assert_eq!(s.pay(id), then);
        assert_eq!(s.balance(&s.aids.address), 0);
    }
}

/// How the US insures its farmers against hurricanes: later storm data can add
/// a county, and never removes one.
#[test]
fn a_later_figure_can_add_a_payment_and_never_takes_one_back() {
    let cases = [
        // The first figure pays, whatever the report says.
        ([920, 932], [Paid, Paid]),
        // It misses the line, so the money waits for the report.
        ([921, 920], [Waiting, Paid]),
        ([921, 921], [Waiting, Returned]),
    ];
    for ([bulletin, last], then) in cases {
        let s = setup();
        let both = vec![&s.env, s.part(&[FIRST, REPORT], 920, HALF)];
        let id = s.aids.open(&Terms {
            parts: both,
            ..s.terms()
        });
        s.answer(&[mb(bulletin)]);
        let now = match s.aids.try_pay(&id) {
            Ok(outcomes) => outcomes.unwrap().get(0),
            Err(e) => (e == Ok(Error::NotFinalYet)).then_some(Waiting),
        };
        assert_eq!(now, Some(then[0]));
        s.answer(&[mb(bulletin), mb(last)]);
        if now == Some(Waiting) {
            s.aids.pay(&id);
        }
        assert_eq!(s.aids.aid(&id).outcomes, vec![&s.env, then[1]]);
        let each = if then[1] == Paid { HALF } else { 0 };
        assert_eq!(s.money(), [each, each, 0, 2 * each]);
    }
}

/// A part that waits doesn't hold up the ones after it.
#[test]
fn parts_are_paid_in_any_order() {
    let s = setup();
    let parts = vec![
        &s.env,
        s.part(&[REPORT], 920, HALF),
        s.part(&[FIRST, REPORT], 900, HALF),
        s.part(&[FIRST], 932, HALF),
    ];
    let id = s.aids.open(&Terms { parts, ..s.terms() });
    s.answer(&[mb(920)]);
    assert_eq!(s.pay(id), [Waiting, Waiting, Paid]);
    assert_eq!(s.balance(&s.ann), HALF);
    // What was paid isn't paid again, and what comes together goes out together.
    s.answer(&[mb(920), mb(899)]);
    assert_eq!(s.pay(id), [Paid; 3]);
    assert_eq!(s.money(), [3 * HALF, 3 * HALF, 0, 6 * HALF]);
}

#[test]
fn heat_pays_from_the_line_up() {
    let s = setup();
    let parts = vec![
        &s.env,
        s.part(&[FIRST], 97, HALF),
        s.part(&[REPORT], 97, HALF),
    ];
    let id = s.aids.open(&Terms {
        cmp: Cmp::Gte,
        parts,
        ..s.terms()
    });
    s.answer(&[mb(97), mb(96)]);
    assert_eq!(s.pay(id), [Paid, Returned]);
}

#[test]
fn a_figure_that_isnt_final_in_time_doesnt_count() {
    let s = setup();
    let id = s.aids.open(&s.terms());
    s.answer(&[mb(920)]);
    assert_eq!(s.pay(id), [Paid, Waiting]);
    s.at(FALLBACK - 1);
    assert_eq!(s.aids.try_pay(&id), Err(Ok(Error::NotFinalYet)));
    s.at(FALLBACK);
    assert_eq!(s.pay(id), [Paid, Returned]);
    assert_eq!(s.money(), [HALF, HALF, 0, 2 * HALF]);
}

#[test]
fn one_that_is_final_still_counts_after_that() {
    let s = setup();
    let id = s.aids.open(&s.terms());
    s.answer(&[mb(892), mb(897)]);
    s.at(FALLBACK);
    assert_eq!(s.pay(id), [Paid, Paid]);
}

#[test]
fn a_cancelled_report_isnt_waited_for() {
    let s = setup();
    let id = s.aids.open(&s.terms());
    s.answer(&[mb(920), Resolution::Unavailable]);
    assert_eq!(s.pay(id), [Paid, Returned]);
}

#[test]
fn without_any_figure_the_fund_gets_everything_back() {
    let s = setup();
    let id = s.aids.open(&s.terms());
    s.at(FALLBACK);
    assert_eq!(s.pay(id), [Returned, Returned]);
    assert_eq!(s.money(), [0, 0, 0, 0]);
}

#[test]
fn an_account_that_cant_take_the_money_holds_up_nobody() {
    let s = setup();
    let id = s.aids.open(&s.terms());
    s.answer(&[mb(920), mb(932)]);
    s.can_take(&s.ann, false);
    s.can_take(&s.fund, false);
    assert_eq!(s.pay(id), [Paid, Returned]);
    assert_eq!(s.balance(&s.bob), HALF);
    assert_eq!(s.aids.kept(&id, &s.ann), HALF);
    assert_eq!(s.aids.kept(&id, &s.fund), 2 * HALF);
    assert_eq!(s.aids.kept(&id, &s.bob), 0);
    // It is still there when the account can take it.
    assert!(s.aids.try_collect(&id, &s.ann).is_err());
    s.can_take(&s.ann, true);
    s.can_take(&s.fund, true);
    assert_eq!(s.aids.collect(&id, &s.ann), HALF);
    assert_eq!(s.aids.collect(&id, &s.fund), 2 * HALF);
    assert_eq!(s.money(), [HALF, HALF, 0, 2 * HALF]);
    let again = s.aids.try_collect(&id, &s.ann);
    assert_eq!(again, Err(Ok(Error::NothingKept)));
}

#[test]
fn more_than_one_payment_can_wait_for_the_same_account() {
    let s = setup();
    let id = s.aids.open(&s.terms());
    s.can_take(&s.ann, false);
    s.answer(&[mb(892)]);
    s.aids.pay(&id);
    s.answer(&[mb(892), mb(897)]);
    s.aids.pay(&id);
    s.can_take(&s.ann, true);
    assert_eq!(s.aids.collect(&id, &s.ann), 2 * HALF);
}

#[test]
fn terms_that_cant_work_are_refused() {
    let s = setup();
    let refused = |terms: Terms| {
        assert_eq!(s.aids.try_open(&terms), Err(Ok(Error::InvalidTerms)));
    };
    let nobody = vec![&s.env];
    refused(Terms {
        people: nobody,
        ..s.terms()
    });
    let ann_twice = vec![&s.env, s.ann.clone(), s.bob.clone(), s.ann.clone()];
    refused(Terms {
        people: ann_twice,
        ..s.terms()
    });
    let crowd = |n| Vec::from_iter(&s.env, (0..n).map(|_| Address::generate(&s.env)));
    refused(Terms {
        people: crowd(MAX_PEOPLE + 1),
        ..s.terms()
    });
    let half = s.part(&[FIRST], 932, HALF);
    let parts = |parts: &[Part]| Terms {
        parts: Vec::from_slice(&s.env, parts),
        ..s.terms()
    };
    let too_many = [(); MAX_PARTS as usize + 1].map(|_| half.clone());
    refused(parts(&[]));
    refused(parts(&too_many));
    refused(parts(&[half.clone(), s.part(&[REPORT], 920, 0)]));
    refused(parts(&[half.clone(), s.part(&[], 920, HALF)]));
    let versions = [(); MAX_VERSIONS as usize + 1].map(|_| FIRST);
    refused(parts(&[half, s.part(&versions, 920, HALF)]));
    refused(Terms {
        fallback_at: LANDFALL,
        ..s.terms()
    });
    refused(Terms {
        scale: 1,
        ..s.terms()
    });
    assert_eq!(s.money(), [0, 0, 0, 0]);
    // The shortest wait there is.
    let fallback_at = LANDFALL + 1;
    s.aids.open(&Terms {
        fallback_at,
        ..s.terms()
    });
}

/// The network's limits for one transaction: 200 written entries and 16 KB of
/// events. The bookkeeping of the test environment needs more than its budget.
#[test]
fn one_transaction_pays_the_longest_list_on_the_longest_terms() {
    let s = setup();
    s.env.cost_estimate().budget().reset_unlimited();
    let people = (0..MAX_PEOPLE).map(|_| Address::generate(&s.env));
    let people = Vec::from_iter(&s.env, people);
    let versions = [(); MAX_VERSIONS as usize].map(|_| FIRST);
    let part = |_| s.part(&versions, 920, HALF);
    let id = s.aids.open(&Terms {
        people: people.clone(),
        parts: Vec::from_iter(&s.env, (0..MAX_PARTS).map(part)),
        ..s.terms()
    });
    s.answer(&[mb(920)]);
    s.aids.pay(&id);
    let used = s.env.cost_estimate().resources();
    assert!(used.write_entries <= 200 && used.contract_events_size_bytes <= 16_384);
    let whole = i128::from(MAX_PARTS) * HALF;
    assert!(people.iter().all(|p| s.balance(&p) == whole));
}

#[test]
fn a_version_the_oracle_doesnt_know_is_refused_before_any_money_moves() {
    let s = setup();
    let unknown = Policy::Label(symbol_short!("FINAL"));
    let known = s.part(&[FIRST], 932, HALF);
    let parts = vec![&s.env, known, s.part(&[FIRST, unknown], 920, HALF)];
    assert!(s.aids.try_open(&Terms { parts, ..s.terms() }).is_err());
    assert_eq!(s.money(), [0, 0, 0, 0]);
}

#[test]
fn what_isnt_there_is_said() {
    let s = setup();
    assert_eq!(s.aids.try_aid(&0), Err(Ok(Error::AidUnknown)));
    assert_eq!(s.aids.try_pay(&0), Err(Ok(Error::AidUnknown)));
    let collected = s.aids.try_collect(&0, &s.ann);
    assert_eq!(collected, Err(Ok(Error::AidUnknown)));
    let id = s.aids.open(&s.terms());
    let collected = s.aids.try_collect(&id, &s.ann);
    assert_eq!(collected, Err(Ok(Error::NothingKept)));
}

#[test]
fn only_the_fund_signs() {
    let s = setup();
    let here = s.aids.address.clone();
    let call = |of: &Address, name, args, sub| AuthorizedInvocation {
        function: AuthorizedFunction::Contract((of.clone(), Symbol::new(&s.env, name), args)),
        sub_invocations: sub,
    };
    let terms = s.terms();
    let id = s.aids.open(&terms);
    let paid_in = (s.fund.clone(), here.clone(), 4 * HALF).into_val(&s.env);
    let transfer = call(&s.token, "transfer", paid_in, std::vec![]);
    let opened = call(
        &here,
        "open",
        (terms,).into_val(&s.env),
        std::vec![transfer],
    );
    assert_eq!(s.env.auths(), [(s.fund.clone(), opened)]);

    // Anyone can do the rest.
    s.answer(&[mb(920), mb(932)]);
    s.can_take(&s.ann, false);
    s.aids.pay(&id);
    assert_eq!(s.env.auths(), []);
    s.can_take(&s.ann, true);
    s.aids.collect(&id, &s.ann);
    assert_eq!(s.env.auths(), []);
}

#[test]
fn every_change_emits() {
    let s = setup();
    let here = &s.aids.address;
    let said = |events: &[soroban_sdk::xdr::ContractEvent]| {
        let all = s.env.events().all().filter_by_contract(here);
        assert_eq!(all, events.to_vec());
    };
    let (fund, to, amount) = (s.fund.clone(), s.ann.clone(), HALF);
    let id = s.aids.open(&s.terms());
    said(&[Opened { id, fund }.to_xdr(&s.env, here)]);
    let decided = |part, outcome| Decided { id, part, outcome }.to_xdr(&s.env, here);
    s.answer(&[mb(920)]);
    s.can_take(&to, false);
    // Nothing goes back to the fund yet, so nothing is kept for it either.
    s.can_take(&s.fund, false);
    s.aids.pay(&id);
    let kept = Kept {
        id,
        to: to.clone(),
        amount,
    }
    .to_xdr(&s.env, here);
    said(&[decided(0, Paid), kept]);
    s.can_take(&s.fund, true);
    s.answer(&[mb(920), mb(932)]);
    s.aids.pay(&id);
    said(&[decided(1, Returned)]);
    s.can_take(&to, true);
    s.aids.collect(&id, &to);
    said(&[Collected { id, to, amount }.to_xdr(&s.env, here)]);
}

#[test]
fn what_waits_is_kept_alive() {
    let s = setup();
    let left = |key: DataKey| {
        let ttl = || s.env.storage().persistent().get_ttl(&key);
        s.env.as_contract(&s.aids.address, ttl)
    };
    let instance = || s.env.storage().instance().get_ttl();
    let here = &s.aids.address;
    let open = || _ = s.aids.open(&s.terms());
    check_renewal(&s.env, || s.env.as_contract(here, instance), open);

    // Each call pays the part whose line the storm has just reached, and the
    // others go on waiting for the report.
    let lines = [932, 920, 900];
    let part = |line| s.part(&[FIRST, REPORT], line, HALF);
    let parts = Vec::from_iter(&s.env, lines.map(part));
    let id = s.aids.open(&Terms { parts, ..s.terms() });
    s.can_take(&s.ann, false);
    let calls = Cell::new(0);
    let pay = || {
        s.answer(&[mb(lines[calls.replace(calls.get() + 1)])]);
        s.aids.pay(&id);
    };
    let kept = DataKey::Kept(id, s.ann.clone());
    check_renewal(
        &s.env,
        || left(DataKey::Aid(id)).min(left(kept.clone())),
        pay,
    );
}

/// Patricia on the oracle contract itself, which wants two signatures on every
/// figure and answers only when nobody can challenge it any more.
#[test]
fn with_the_real_oracle_each_part_waits_until_its_figure_is_final() {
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
    let labels = vec![env, symbol_short!("UPDATE"), symbol_short!("REPORT")];
    oracle.register_series(&STORM, &symbol_short!("mb"), &0, &labels);
    let propose = |label: &str, value: i128, doc: u8| {
        let v = attested(env, label, value, env.ledger().timestamp() - 10, doc);
        let claim = Claim {
            oracle: &oracle.address,
            series: &STORM,
            period: PERIOD,
            attempt: 0,
            input: &v,
        };
        oracle.propose(&STORM, &PERIOD, &v, &claim.sign(env, &keys, &[0, 1]));
    };
    let id = s.aids.open(&Terms {
        oracle: oracle.address.clone(),
        ..s.terms()
    });
    propose("UPDATE", 920, 1);
    assert_eq!(s.aids.try_pay(&id), Err(Ok(Error::NotFinalYet)));
    s.at(LANDFALL + window);
    assert_eq!(s.pay(id), [Paid, Waiting]);
    propose("REPORT", 932, 2);
    assert_eq!(s.aids.try_pay(&id), Err(Ok(Error::NotFinalYet)));
    s.at(LANDFALL + 2 * window);
    assert_eq!(s.pay(id), [Paid, Returned]);
    assert_eq!(s.money(), [HALF, HALF, 0, 2 * HALF]);
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(64))]

    /// Whatever the figures say, each person has the parts that reached their
    /// line, the fund has the rest, and other aid keeps its money. It makes no
    /// difference how often somebody asked for the payment in between.
    #[test]
    fn nothing_is_created_stuck_or_taken_from_other_aid(
        parts in prop::collection::vec(
            (1i128..=1_000 * USDC, 900i128..=940, 0usize..3),
            1..=MAX_PARTS as usize,
        ),
        people in 1u32..=12,
        figures in prop::array::uniform2(900i128..=940),
        cancelled in any::<bool>(),
        hot in any::<bool>(),
        early in any::<bool>(),
        frozen in 0u32..=12,
    ) {
        let s = setup();
        let other = s.aids.open(&s.terms());
        let list = Vec::from_iter(&s.env, (0..people).map(|_| Address::generate(&s.env)));
        let versions: [&[Policy]; 3] = [&[FIRST], &[REPORT], &[FIRST, REPORT]];
        let id = s.aids.open(&Terms {
            cmp: if hot { Cmp::Gte } else { Cmp::Lte },
            parts: Vec::from_iter(
                &s.env,
                parts.iter().map(|&(amount, line, on)| s.part(versions[on], line, amount)),
            ),
            people: list.clone(),
            ..s.terms()
        });
        let frozen = list.get(frozen);
        if let Some(f) = &frozen {
            s.can_take(f, false);
        }
        let last = if cancelled { Resolution::Unavailable } else { mb(figures[1]) };
        if early {
            s.answer(&[mb(figures[0])]);
            let paid = s.aids.try_pay(&id);
            prop_assert!(paid.is_ok() || paid == Err(Ok(Error::NotFinalYet)));
        }
        s.answer(&[mb(figures[0]), last]);
        let reached = |i: usize, line: i128| {
            (i == 0 || !cancelled)
                && if hot { figures[i] >= line } else { figures[i] <= line }
        };
        let due = parts.iter().map(|&(amount, line, on)| {
            let yes = (on != 1 && reached(0, line)) || (on != 0 && reached(1, line));
            (amount, yes)
        });
        let then = s.aids.try_pay(&id);
        prop_assert!(then.is_ok() || (early && then == Err(Ok(Error::NothingLeft))));
        let outcomes = s.aids.aid(&id).outcomes;
        let expected = due.clone().map(|(_, yes)| if yes { Paid } else { Returned });
        prop_assert!(outcomes.iter().eq(expected));

        let each: i128 = due.filter(|(_, yes)| *yes).map(|(amount, _)| amount).sum();
        if let Some(f) = &frozen {
            prop_assert_eq!(s.balance(f), 0);
            s.can_take(f, true);
            prop_assert_eq!(s.aids.try_collect(&id, f).is_ok(), each > 0);
        }
        for person in list.iter() {
            prop_assert_eq!(s.balance(&person), each);
        }
        prop_assert_eq!(s.balance(&s.aids.address), 4 * HALF);
        prop_assert_eq!(s.money()[3], 4 * HALF + each * i128::from(people));
        s.answer(&[mb(920), mb(932)]);
        prop_assert_eq!(s.pay(other), [Paid, Returned]);
        prop_assert_eq!(s.balance(&s.aids.address), 0);
    }
}
