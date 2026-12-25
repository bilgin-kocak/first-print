//! Market tests: every error, every settle branch against a mock oracle, a
//! full flow against the real oracle, and payout properties (SPEC §5.2).
extern crate std;

use super::*;
use fp_testkit::{gov, network_id, pubkeys, test_key, Claim, SigningKey, TESTNET};
use fp_types::SeriesConfig;
use proptest::prelude::*;
use soroban_sdk::{
    contract, contractimpl, symbol_short,
    testutils::{
        storage::{Instance as _, Persistent as _},
        Address as _, AuthorizedFunction, AuthorizedInvocation, Events as _, IssuerFlags,
        Ledger as _,
    },
    token::{StellarAssetClient, TokenClient},
    vec,
    xdr::{ScErrorCode, ScErrorType},
    Event, IntoVal,
};

const T0: u64 = 1_797_000_000;
const CLOSES: u64 = T0 + 1_000;
const RESOLVE_BY: u64 = T0 + 10_000;
const Q3: u32 = 20263;

// ---------------------------------------------------------------------------
// Mock oracle: returns whatever resolution the test sets.
// ---------------------------------------------------------------------------

#[contract]
pub struct MockOracle;

#[contractimpl]
impl MockOracle {
    pub fn set(env: Env, r: Resolution) {
        env.storage().instance().set(&symbol_short!("r"), &r);
    }

    pub fn set_fail(env: Env, fail: bool) {
        env.storage().instance().set(&symbol_short!("fail"), &fail);
    }

    pub fn resolve(env: Env, _series: Symbol, _period: u32, _policy: Policy) -> Resolution {
        if env
            .storage()
            .instance()
            .get(&symbol_short!("fail"))
            .unwrap_or(false)
        {
            panic!("oracle failure");
        }
        env.storage()
            .instance()
            .get(&symbol_short!("r"))
            .unwrap_or(Resolution::Pending)
    }

    pub fn series(env: Env, id: Symbol) -> SeriesConfig {
        if id != gdp(&env) {
            panic!("unknown series");
        }
        SeriesConfig {
            unit: symbol_short!("pct"),
            scale: 1,
            labels: vec![
                &env,
                symbol_short!("ADV"),
                symbol_short!("SECOND"),
                symbol_short!("THIRD"),
            ],
        }
    }
}

fn gdp(env: &Env) -> Symbol {
    Symbol::new(env, "US_REAL_GDP_SAAR")
}

struct Setup<'a> {
    env: Env,
    id: Address,
    client: MarketContractClient<'a>,
    oracle: Address,
    mock: MockOracleClient<'a>,
    token: Address,
}

fn setup<'a>() -> Setup<'a> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(T0);
    let admin = Address::generate(&env);
    let asset = env.register_stellar_asset_contract_v2(admin);
    asset.issuer().set_flag(IssuerFlags::RevocableFlag);
    let token = asset.address();
    let oracle = env.register(MockOracle, ());
    let id = env.register(MarketContract, (oracle.clone(), token.clone()));
    Setup {
        client: MarketContractClient::new(&env, &id),
        mock: MockOracleClient::new(&env, &oracle),
        env,
        id,
        oracle,
        token,
    }
}

impl Setup<'_> {
    fn terms(&self) -> Terms {
        Terms {
            oracle: self.oracle.clone(),
            series: gdp(&self.env),
            period: Q3,
            policy: Policy::Label(symbol_short!("THIRD")),
            cmp: Cmp::Gte,
            threshold: 43,
            scale: 1,
            token: self.token.clone(),
            betting_closes_at: CLOSES,
            resolve_by: RESOLVE_BY,
            question: String::from_str(
                &self.env,
                "Will BEA's third estimate of Q3 2026 real GDP growth be >= 4.3%?",
            ),
        }
    }

    fn user(&self, funds: i128) -> Address {
        let u = Address::generate(&self.env);
        if funds > 0 {
            StellarAssetClient::new(&self.env, &self.token).mint(&u, &funds);
        }
        u
    }

    fn create(&self) -> u64 {
        self.client.create(&self.user(0), &self.terms())
    }

    fn balance(&self, a: &Address) -> i128 {
        TokenClient::new(&self.env, &self.token).balance(a)
    }

    fn ready(&self, value: i128) -> Resolution {
        Resolution::Ready(value, symbol_short!("THIRD"), T0 + 2_000)
    }
}

// ---------------------------------------------------------------------------
// create
// ---------------------------------------------------------------------------

#[test]
fn create_stores_market_emits_and_records_auth() {
    let s = setup();
    let env = &s.env;
    let creator = s.user(0);
    let terms = s.terms();
    assert_eq!(s.client.create(&creator, &terms), 0);
    let ev = Created {
        id: 0,
        creator: creator.clone(),
        series: gdp(env),
        period: Q3,
        policy: terms.policy.clone(),
        cmp: Cmp::Gte,
        threshold: 43,
        betting_closes_at: CLOSES,
        resolve_by: RESOLVE_BY,
    };
    assert_eq!(
        env.events().all().filter_by_contract(&s.id),
        std::vec![ev.to_xdr(env, &s.id)]
    );
    assert_eq!(
        env.auths(),
        std::vec![(
            creator.clone(),
            AuthorizedInvocation {
                function: AuthorizedFunction::Contract((
                    s.id.clone(),
                    symbol_short!("create"),
                    (creator.clone(), terms.clone()).into_val(env),
                )),
                sub_invocations: std::vec![],
            }
        )]
    );
    let m = s.client.market(&0);
    assert_eq!(m.creator, creator);
    assert_eq!(m.terms, terms);
    assert_eq!(m.state, State::Open);
    assert_eq!((m.yes_pool, m.no_pool), (0, 0));
    assert_eq!(s.create(), 1);
    assert_eq!(s.client.market_count(), 2);
    assert_eq!(
        s.client.config(),
        MarketConfig {
            oracle: s.oracle.clone(),
            token: s.token.clone()
        }
    );
}

#[test]
fn create_rejects_invalid_terms() {
    let s = setup();
    let env = &s.env;
    let creator = s.user(0);
    let base = s.terms();
    let mut cases = std::vec::Vec::new();
    let mut t = base.clone();
    t.oracle = Address::generate(env);
    cases.push(t);
    let mut t = base.clone();
    t.token = Address::generate(env);
    cases.push(t);
    let mut t = base.clone();
    t.betting_closes_at = T0;
    cases.push(t);
    let mut t = base.clone();
    t.resolve_by = CLOSES - 1;
    cases.push(t);
    let mut t = base.clone();
    t.question = String::from_str(env, "");
    cases.push(t);
    let mut t = base.clone();
    t.question = String::from_str(env, &"x".repeat(201));
    cases.push(t);
    for (i, t) in cases.iter().enumerate() {
        assert_eq!(
            s.client.try_create(&creator, t),
            Err(Ok(Error::InvalidTerms)),
            "case {i}"
        );
    }
    let mut equal = base.clone();
    equal.resolve_by = CLOSES;
    s.client.create(&creator, &equal);
}

#[test]
fn create_cross_checks_the_oracle_series() {
    let s = setup();
    let creator = s.user(0);
    let mut t = s.terms();
    t.series = symbol_short!("NOPE");
    assert_eq!(
        s.client.try_create(&creator, &t),
        Err(Ok(Error::SeriesUnknown))
    );
    let mut t = s.terms();
    t.scale = 0;
    assert_eq!(
        s.client.try_create(&creator, &t),
        Err(Ok(Error::ScaleMismatch))
    );
    let mut t = s.terms();
    t.policy = Policy::Label(symbol_short!("FOURTH"));
    assert_eq!(
        s.client.try_create(&creator, &t),
        Err(Ok(Error::LabelNotAllowed))
    );
    for policy in [Policy::FirstPrint, Policy::AsOf(T0)] {
        let mut t = s.terms();
        t.policy = policy;
        s.client.create(&creator, &t);
    }
}

// ---------------------------------------------------------------------------
// bet
// ---------------------------------------------------------------------------

#[test]
fn bet_moves_tokens_updates_pools_emits_and_records_auth() {
    let s = setup();
    let env = &s.env;
    let id = s.create();
    let u = s.user(1_000);
    s.client.bet(&u, &id, &Side::Yes, &300);
    let ev = Bet {
        id,
        user: u.clone(),
        side: Side::Yes,
        amount: 300,
    };
    assert_eq!(
        env.events().all().filter_by_contract(&s.id),
        std::vec![ev.to_xdr(env, &s.id)]
    );
    assert_eq!(
        env.auths(),
        std::vec![(
            u.clone(),
            AuthorizedInvocation {
                function: AuthorizedFunction::Contract((
                    s.id.clone(),
                    symbol_short!("bet"),
                    (u.clone(), id, Side::Yes, 300i128).into_val(env),
                )),
                sub_invocations: std::vec![AuthorizedInvocation {
                    function: AuthorizedFunction::Contract((
                        s.token.clone(),
                        symbol_short!("transfer"),
                        (u.clone(), s.id.clone(), 300i128).into_val(env),
                    )),
                    sub_invocations: std::vec![],
                }],
            }
        )]
    );
    s.client.bet(&u, &id, &Side::No, &200);
    s.client.bet(&u, &id, &Side::Yes, &100);
    assert_eq!(s.balance(&u), 400);
    assert_eq!(s.balance(&s.id), 600);
    let m = s.client.market(&id);
    assert_eq!((m.yes_pool, m.no_pool), (400, 200));
    assert_eq!(
        s.client.position(&id, &u),
        Position {
            yes: 400,
            no: 200,
            claimed: false
        }
    );
}

#[test]
fn bet_errors() {
    let s = setup();
    let id = s.create();
    let u = s.user(1_000);
    assert_eq!(
        s.client.try_bet(&u, &id, &Side::Yes, &0),
        Err(Ok(Error::InvalidAmount))
    );
    assert_eq!(
        s.client.try_bet(&u, &id, &Side::Yes, &-5),
        Err(Ok(Error::InvalidAmount))
    );
    assert_eq!(
        s.client.try_bet(&u, &9, &Side::Yes, &5),
        Err(Ok(Error::MarketNotFound))
    );
    s.env.ledger().set_timestamp(CLOSES - 1);
    s.client.bet(&u, &id, &Side::Yes, &5);
    s.env.ledger().set_timestamp(CLOSES);
    assert_eq!(
        s.client.try_bet(&u, &id, &Side::Yes, &5),
        Err(Ok(Error::BettingClosed))
    );
}

/// The error is the token's, whose code 10 means too little balance.
#[test]
fn a_bet_above_the_balance_counts_for_nothing() {
    let s = setup();
    let id = s.create();
    let u = s.user(4);
    let answer = s.client.try_bet(&u, &id, &Side::Yes, &5);
    assert_eq!(answer, Err(Ok(Error::SeriesUnknown)));
    assert_eq!(s.balance(&u), 4);
    assert_eq!(s.client.market(&id).yes_pool, 0);
    assert_eq!(s.client.position(&id, &u), Position::default());
}

#[test]
fn bet_requires_the_users_auth() {
    let s = setup();
    let id = s.create();
    let u = s.user(1_000);
    s.env.set_auths(&[]);
    assert!(matches!(
        s.client.try_bet(&u, &id, &Side::Yes, &5),
        Err(Err(_))
    ));
}

/// A token that calls the market from inside its transfer, and keeps the error.
#[contract]
pub struct CallingToken;

#[contractimpl]
impl CallingToken {
    pub fn transfer(env: Env, _from: Address, to: Address, _amount: i128) {
        let call = MarketContractClient::new(&env, &to).try_market_count();
        let error = call.unwrap_err().unwrap();
        env.storage().instance().set(&symbol_short!("e"), &error);
    }
}

/// `bet` relies on this: it calls the token before it stores anything.
#[test]
fn a_token_cant_call_back_into_a_running_bet() {
    let s = setup();
    let env = &s.env;
    let token = env.register(CallingToken, ());
    let id = env.register(MarketContract, (s.oracle.clone(), token.clone()));
    let market = MarketContractClient::new(env, &id);
    let user = s.user(0);
    let mut terms = s.terms();
    terms.token = token.clone();
    market.create(&user, &terms);
    market.bet(&user, &0, &Side::Yes, &100);
    // "Contract re-entry is not allowed" in soroban-env-host.
    let reentry = (ScErrorType::Context, ScErrorCode::InvalidAction);
    let error = || env.storage().instance().get(&symbol_short!("e"));
    let got: Option<soroban_sdk::Error> = env.as_contract(&token, error);
    assert_eq!(got, Some(reentry.into()));
    // The same call works once the bet is over.
    assert_eq!(market.market_count(), 1);
}

// ---------------------------------------------------------------------------
// settle
// ---------------------------------------------------------------------------

/// A market with YES 100 + 300 and NO 200, ready to settle.
fn funded(s: &Setup) -> (u64, Address, Address, Address) {
    let id = s.create();
    let (a, b, c) = (s.user(1_000), s.user(1_000), s.user(1_000));
    s.client.bet(&a, &id, &Side::Yes, &100);
    s.client.bet(&b, &id, &Side::Yes, &300);
    s.client.bet(&c, &id, &Side::No, &200);
    s.env.ledger().set_timestamp(CLOSES);
    (id, a, b, c)
}

#[test]
fn settle_before_close_is_not_ready() {
    let s = setup();
    let id = s.create();
    s.mock.set(&s.ready(44));
    s.env.ledger().set_timestamp(CLOSES - 1);
    assert_eq!(s.client.try_settle(&id), Err(Ok(Error::NotReady)));
    assert_eq!(s.client.try_settle(&7), Err(Ok(Error::MarketNotFound)));
}

#[test]
fn settle_ready_resolves_by_comparison_and_emits() {
    let s = setup();
    let env = &s.env;
    let (id, ..) = funded(&s);
    s.mock.set(&s.ready(43));
    assert_eq!(s.client.settle(&id), State::Resolved(Side::Yes));
    let ev = Settled {
        id,
        state: State::Resolved(Side::Yes),
        answer: OracleAnswer::Answered(s.ready(43)),
    };
    assert_eq!(
        env.events().all().filter_by_contract(&s.id),
        std::vec![ev.to_xdr(env, &s.id)]
    );
    let m = s.client.market(&id);
    assert_eq!(m.answer, OracleAnswer::Answered(s.ready(43)));
    assert_eq!(m.settled_at, CLOSES);
    assert_eq!(s.client.try_settle(&id), Err(Ok(Error::AlreadySettled)));

    s.env.ledger().set_timestamp(T0);
    let (id2, ..) = funded(&s);
    s.mock.set(&s.ready(42));
    assert_eq!(s.client.settle(&id2), State::Resolved(Side::No));
}

#[test]
fn settle_pending_waits_until_resolve_by_then_voids() {
    let s = setup();
    let (id, ..) = funded(&s);
    s.mock.set(&Resolution::Pending);
    assert_eq!(s.client.try_settle(&id), Err(Ok(Error::NotReady)));
    s.env.ledger().set_timestamp(RESOLVE_BY - 1);
    assert_eq!(s.client.try_settle(&id), Err(Ok(Error::NotReady)));
    s.env.ledger().set_timestamp(RESOLVE_BY);
    assert_eq!(s.client.settle(&id), State::Void);
    assert_eq!(
        s.client.market(&id).answer,
        OracleAnswer::Answered(Resolution::Pending)
    );
}

#[test]
fn settle_ready_after_resolve_by_still_resolves() {
    let s = setup();
    let (id, ..) = funded(&s);
    s.mock.set(&s.ready(50));
    s.env.ledger().set_timestamp(RESOLVE_BY + 1);
    assert_eq!(s.client.settle(&id), State::Resolved(Side::Yes));
}

#[test]
fn settle_unavailable_voids() {
    let s = setup();
    let (id, ..) = funded(&s);
    s.mock.set(&Resolution::Unavailable);
    assert_eq!(s.client.settle(&id), State::Void);
}

#[test]
fn settle_with_empty_winning_pool_voids() {
    let s = setup();
    let id = s.create();
    let u = s.user(1_000);
    s.client.bet(&u, &id, &Side::No, &100);
    s.env.ledger().set_timestamp(CLOSES);
    s.mock.set(&s.ready(44));
    assert_eq!(s.client.settle(&id), State::Void);
    assert_eq!(s.client.claim(&u, &id), 100);
}

#[test]
fn settle_oracle_failure_waits_then_voids() {
    let s = setup();
    let (id, ..) = funded(&s);
    s.mock.set_fail(&true);
    assert_eq!(s.client.try_settle(&id), Err(Ok(Error::OracleError)));
    s.env.ledger().set_timestamp(RESOLVE_BY);
    assert_eq!(s.client.settle(&id), State::Void);
    assert_eq!(s.client.market(&id).answer, OracleAnswer::Failed);
}

// ---------------------------------------------------------------------------
// claim
// ---------------------------------------------------------------------------

#[test]
fn claim_pays_winners_pro_rata_once() {
    let s = setup();
    let env = &s.env;
    let (id, a, b, c) = funded(&s);
    s.mock.set(&s.ready(44));
    s.client.settle(&id);
    assert_eq!(s.client.claim(&a, &id), 150);
    let ev = Claimed {
        id,
        user: a.clone(),
        amount: 150,
    };
    assert_eq!(
        env.events().all().filter_by_contract(&s.id),
        std::vec![ev.to_xdr(env, &s.id)]
    );
    assert_eq!(s.client.claim(&b, &id), 450);
    assert_eq!(s.balance(&a), 1_050);
    assert_eq!(s.balance(&b), 1_150);
    assert_eq!(s.balance(&s.id), 0);
    assert_eq!(s.client.try_claim(&a, &id), Err(Ok(Error::AlreadyClaimed)));
    assert_eq!(s.client.try_claim(&c, &id), Err(Ok(Error::NothingToClaim)));
    assert_eq!(
        s.client.try_claim(&s.user(0), &id),
        Err(Ok(Error::NothingToClaim))
    );
    assert!(s.client.position(&id, &a).claimed);
}

#[test]
fn claim_refunds_every_stake_when_void() {
    let s = setup();
    let (id, a, b, c) = funded(&s);
    s.mock.set(&Resolution::Unavailable);
    s.client.settle(&id);
    assert_eq!(s.client.claim(&a, &id), 100);
    assert_eq!(s.client.claim(&b, &id), 300);
    assert_eq!(s.client.claim(&c, &id), 200);
    for u in [&a, &b, &c] {
        assert_eq!(s.balance(u), 1_000);
    }
}

#[test]
fn claim_errors() {
    let s = setup();
    let (id, a, ..) = funded(&s);
    assert_eq!(s.client.try_claim(&a, &id), Err(Ok(Error::NotSettled)));
    assert_eq!(s.client.try_claim(&a, &5), Err(Ok(Error::MarketNotFound)));
}

/// A frozen account stands for any that can't take the money.
#[test]
fn a_payout_that_the_token_refused_can_be_claimed_again() {
    let s = setup();
    let (id, a, ..) = funded(&s);
    s.mock.set(&s.ready(44));
    s.client.settle(&id);
    let token = StellarAssetClient::new(&s.env, &s.token);
    token.set_authorized(&a, &false);
    assert!(s.client.try_claim(&a, &id).is_err());
    assert!(!s.client.position(&id, &a).claimed);
    token.set_authorized(&a, &true);
    assert_eq!(s.client.claim(&a, &id), 150);
}

#[test]
fn claim_requires_the_users_auth() {
    let s = setup();
    let (id, a, ..) = funded(&s);
    s.mock.set(&s.ready(44));
    s.client.settle(&id);
    s.env.set_auths(&[]);
    assert!(matches!(s.client.try_claim(&a, &id), Err(Err(_))));
    assert!(!s.client.position(&id, &a).claimed);
}

#[test]
fn compare_table() {
    let rows = [
        (Cmp::Gt, 44, true),
        (Cmp::Gt, 43, false),
        (Cmp::Gte, 43, true),
        (Cmp::Gte, 42, false),
        (Cmp::Lt, 42, true),
        (Cmp::Lt, 43, false),
        (Cmp::Lte, 43, true),
        (Cmp::Lte, 44, false),
    ];
    for (cmp, value, want) in rows {
        assert_eq!(compare(value, cmp, 43), want, "{cmp:?} {value}");
    }
}

// ---------------------------------------------------------------------------
// TTL (PLAN C11)
// ---------------------------------------------------------------------------

#[test]
fn every_call_extends_the_ttl_of_what_it_touches() {
    let s = setup();
    let env = &s.env;
    let (creator, user) = (s.user(0), s.user(100));
    let market = DataKey::Market(0);
    let position = DataKey::Position(0, user.clone());
    let assert_extended = |call: &str, touched: &[&DataKey]| {
        env.as_contract(&s.id, || {
            let ttl = env.storage().instance().get_ttl();
            assert_eq!(ttl, TTL_EXTEND_TO, "{call}, the instance");
            for (i, key) in touched.iter().enumerate() {
                let ttl = env.storage().persistent().get_ttl(*key);
                assert_eq!(ttl, TTL_EXTEND_TO, "{call}, entry {i}");
            }
        })
    };
    let check = |call: &str, touched: &[&DataKey], run: &dyn Fn()| {
        // So much later that no earlier extension is enough.
        let later = env.ledger().sequence() + TTL_EXTEND_TO - TTL_THRESHOLD + 1;
        env.ledger().set_sequence_number(later);
        run();
        assert_extended(call, touched);
    };

    assert_extended("__constructor", &[]);
    check("create", &[&market], &|| {
        s.client.create(&creator, &s.terms());
    });
    check("bet", &[&market, &position], &|| {
        s.client.bet(&user, &0, &Side::Yes, &100);
    });
    s.mock.set(&Resolution::Unavailable);
    env.ledger().set_timestamp(CLOSES);
    check("settle", &[&market], &|| {
        s.client.settle(&0);
    });
    check("claim", &[&market, &position], &|| {
        s.client.claim(&user, &0);
    });
    check("market", &[&market], &|| {
        s.client.market(&0);
    });
    check("position", &[&position], &|| {
        s.client.position(&0, &user);
    });
    check("market_count", &[], &|| {
        s.client.market_count();
    });
    check("config", &[], &|| {
        s.client.config();
    });
}

// ---------------------------------------------------------------------------
// Payout properties (SPEC §5.2)
// ---------------------------------------------------------------------------

/// `claim` refuses an open market before it gets here.
#[test]
fn an_open_market_owes_nothing() {
    let pos = Position {
        yes: 5,
        no: 7,
        claimed: false,
    };
    assert_eq!(payout(State::Open, 50, 70, &pos), 0);
}

fn bets_strategy() -> impl Strategy<Value = std::vec::Vec<(usize, bool, i128)>> {
    prop::collection::vec((0usize..6, any::<bool>(), 1i128..1_000_000_000), 1..20)
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(64))]

    #[test]
    fn payouts_never_exceed_the_pool_and_claims_are_idempotent(
        bets in bets_strategy(),
        outcome_kind in 0u8..4,
    ) {
        let s = setup();
        let id = s.create();
        let users: std::vec::Vec<Address> = (0..6).map(|_| s.user(1_000_000_000_000)).collect();
        let mut stakes = [(0i128, 0i128); 6];
        for (u, yes, amount) in &bets {
            let side = if *yes { Side::Yes } else { Side::No };
            s.client.bet(&users[*u], &id, &side, amount);
            if *yes { stakes[*u].0 += amount } else { stakes[*u].1 += amount }
        }
        let total: i128 = stakes.iter().map(|(y, n)| y + n).sum();
        s.env.ledger().set_timestamp(CLOSES);
        s.mock.set(&match outcome_kind {
            0 => s.ready(44),
            1 => s.ready(42),
            2 => Resolution::Unavailable,
            _ => Resolution::Pending,
        });
        if outcome_kind == 3 {
            s.env.ledger().set_timestamp(RESOLVE_BY);
        }
        let state = s.client.settle(&id);
        let mut paid = 0i128;
        for (i, u) in users.iter().enumerate() {
            match s.client.try_claim(u, &id) {
                Ok(Ok(amount)) => {
                    paid += amount;
                    let (y, n) = stakes[i];
                    match state {
                        State::Void => prop_assert_eq!(amount, y + n),
                        State::Resolved(Side::Yes) => prop_assert!(amount >= y),
                        State::Resolved(Side::No) => prop_assert!(amount >= n),
                        State::Open => prop_assert!(false),
                    }
                    prop_assert_eq!(s.client.try_claim(u, &id), Err(Ok(Error::AlreadyClaimed)));
                }
                Err(Ok(Error::NothingToClaim)) => {}
                other => prop_assert!(false, "unexpected claim result {:?}", other),
            }
        }
        prop_assert!(paid <= total);
        if state == State::Void {
            prop_assert_eq!(paid, total);
        }
        // Rounding leaves less than one unit per winner in the contract.
        prop_assert!(total - paid < 6);
        prop_assert_eq!(s.balance(&s.id), total - paid);
    }
}

// ---------------------------------------------------------------------------
// Full flow against the real oracle contract
// ---------------------------------------------------------------------------

#[test]
fn live_third_market_flow_with_the_real_oracle() {
    use fp_oracle::{Oracle, OracleClient as RealOracleClient};
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_network_id(network_id(TESTNET));
    env.ledger().set_timestamp(T0);
    let admin = Address::generate(&env);
    let token = env
        .register_stellar_asset_contract_v2(admin.clone())
        .address();
    let keys: std::vec::Vec<SigningKey> = (0..3).map(test_key).collect();
    let pk = pubkeys(&env, &keys);
    let window = 3_600u64;
    let oracle_id = env.register(
        Oracle,
        (admin.clone(), pk, 2u32, window, token.clone(), 0i128, 0u64),
    );
    let oracle = RealOracleClient::new(&env, &oracle_id);
    oracle.register_series(
        &gdp(&env),
        &symbol_short!("pct"),
        &1,
        &vec![
            &env,
            symbol_short!("ADV"),
            symbol_short!("SECOND"),
            symbol_short!("THIRD"),
        ],
    );
    let propose = |label: &str, value: i128, released_at: u64, doc: u8| {
        let v = gov(&env, label, value, released_at, doc);
        let claim = Claim {
            oracle: &oracle_id,
            series: &gdp(&env),
            period: Q3,
            attempt: 0,
            input: &v,
        };
        let sigs = claim.sign(&env, &keys, &[0, 2]);
        oracle.propose(&gdp(&env), &Q3, &v, &sigs);
    };
    propose("ADV", 34, T0 - 90_000, 1);
    propose("SECOND", 43, T0 - 60_000, 2);

    let market_id = env.register(MarketContract, (oracle_id.clone(), token.clone()));
    let market = MarketContractClient::new(&env, &market_id);
    let terms = Terms {
        oracle: oracle_id.clone(),
        series: gdp(&env),
        period: Q3,
        policy: Policy::Label(symbol_short!("THIRD")),
        cmp: Cmp::Gte,
        threshold: 43,
        scale: 1,
        token: token.clone(),
        betting_closes_at: T0 + 100,
        resolve_by: T0 + 100_000,
        question: String::from_str(
            &env,
            "Will BEA's third estimate of Q3 2026 real GDP growth be >= 4.3%?",
        ),
    };
    let id = market.create(&admin, &terms);
    let yes = Address::generate(&env);
    let no = Address::generate(&env);
    let sac = StellarAssetClient::new(&env, &token);
    sac.mint(&yes, &1_000);
    sac.mint(&no, &1_000);
    market.bet(&yes, &id, &Side::Yes, &100);
    market.bet(&no, &id, &Side::No, &300);

    env.ledger().set_timestamp(T0 + 100);
    assert_eq!(market.try_settle(&id), Err(Ok(Error::NotReady)));
    // Released after the close, posted and proposed 50 minutes later.
    env.ledger().set_timestamp(T0 + 3_150);
    propose("THIRD", 44, T0 + 150, 3);
    assert_eq!(market.try_settle(&id), Err(Ok(Error::NotReady)));
    env.ledger().set_timestamp(T0 + 3_150 + window);
    assert_eq!(market.settle(&id), State::Resolved(Side::Yes));
    assert_eq!(
        market.market(&id).answer,
        OracleAnswer::Answered(Resolution::Ready(44, symbol_short!("THIRD"), T0 + 150))
    );
    assert_eq!(market.claim(&yes, &id), 400);
    assert_eq!(market.try_claim(&no, &id), Err(Ok(Error::NothingToClaim)));
    assert_eq!(TokenClient::new(&env, &token).balance(&yes), 1_300);
}
