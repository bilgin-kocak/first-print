//! Feed tests, all against the real oracle contract: what each name answers
//! and when, every name that has no answer, and the property that the feed says
//! exactly what the oracle says. The last part runs a market another author
//! wrote for token prices, as published on testnet, on both estimates.
extern crate std;

use super::*;
use ed25519_dalek::{Signer, SigningKey};
use fp_oracle::{Oracle, OracleClient as RealOracleClient};
use fp_types::{canonical_claim, claim_message, Anchor, AttestorSig, Tier, VintageInput};
use proptest::prelude::*;
use sha2::{Digest, Sha256};
use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    token::{StellarAssetClient, TokenClient},
    BytesN,
};
use std::{format, string::String, vec::Vec as StdVec};

const Q3: u32 = 20263;
const ADV: u64 = 1_793_277_000; // 2026-10-29 12:30 UTC
const SECOND: u64 = 1_795_613_400; // 2026-11-25 13:30 UTC
const NOW: u64 = 1_798_113_700; // 2026-12-24 12:01:40 UTC, 100 s into a tick
const WINDOW: u64 = 3_600;
const DAY: u64 = 86_400;
const GRACE: u64 = 2 * DAY;
const TICK: u64 = RESOLUTION as u64;
/// 0.1% with 14 decimals: one unit of the oracle's GDP series.
const TENTH: i128 = 10_000_000_000_000;

struct Setup {
    env: Env,
    keys: StdVec<SigningKey>,
    oracle: RealOracleClient<'static>,
    feed: PriceFeedClient<'static>,
}

fn labels(env: &Env, names: &[&str]) -> Vec<Symbol> {
    Vec::from_iter(env, names.iter().map(|l| Symbol::new(env, l)))
}

fn setup() -> Setup {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(NOW);
    let keys: StdVec<SigningKey> = (0..3u8)
        .map(|i| SigningKey::from_bytes(&Sha256::digest([i]).into()))
        .collect();
    let public = Vec::from_iter(
        &env,
        keys.iter()
            .map(|k| BytesN::from_array(&env, &k.verifying_key().to_bytes())),
    );
    let (admin, bond_token) = (Address::generate(&env), Address::generate(&env));
    let id = env.register(
        Oracle,
        (admin, public, 2u32, WINDOW, bond_token, 0i128, GRACE),
    );
    let oracle = RealOracleClient::new(&env, &id);
    let (gdp, pct) = (gdp(&env), symbol_short!("pct"));
    oracle.register_series(
        &gdp,
        &pct,
        &1,
        &labels(&env, &["ADV", "INITIAL", "SECOND", "THIRD"]),
    );
    Setup {
        feed: feed(&env, &oracle, &gdp, 20254),
        env,
        keys,
        oracle,
    }
}

fn gdp(env: &Env) -> Symbol {
    Symbol::new(env, "US_REAL_GDP_SAAR")
}

fn feed(
    env: &Env,
    oracle: &RealOracleClient,
    series: &Symbol,
    first_period: u32,
) -> PriceFeedClient<'static> {
    let id = env.register(FeedContract, (&oracle.address, series, first_period));
    PriceFeedClient::new(env, &id)
}

impl Setup {
    /// Proposes a figure the way the watcher does, signed by two of three attestors.
    fn propose_to(&self, series: &Symbol, period: u32, label: &str, value: i128, released_at: u64) {
        let env = &self.env;
        let label = Symbol::new(env, label);
        let voided = |v: &Vintage| v.status == Status::Voided && v.input.label == label;
        let attempt = self.oracle.vintages(series, &period).iter();
        let attempt = attempt.filter(voided).count() as u32;
        let doc: [u8; 32] = Sha256::digest(format!("{period} {label:?} {attempt}")).into();
        let v = VintageInput {
            label,
            value,
            released_at,
            doc_sha256: BytesN::from_array(env, &doc),
            anchor: Anchor {
                tier: Tier::AttestedOnly,
                tx_hash: BytesN::from_array(env, &[0; 32]),
                ledger: 0,
                posted_at: 0,
            },
            extractor: BytesN::from_array(env, &[0xee; 32]),
        };
        let network = env.ledger().network_id();
        let claim = canonical_claim(
            env,
            &network,
            &self.oracle.address,
            series,
            period,
            attempt,
            &v,
        );
        let message = claim_message(env, &claim).to_array();
        let sigs = [0u32, 2].map(|index| AttestorSig {
            index,
            sig: BytesN::from_array(env, &self.keys[index as usize].sign(&message).to_bytes()),
        });
        self.oracle
            .propose(series, &period, &v, &Vec::from_iter(env, sigs));
    }

    fn propose(&self, label: &str, value: i128, released_at: u64) {
        self.propose_to(&gdp(&self.env), Q3, label, value, released_at);
    }

    /// Q3 2026 as BEA published it, both estimates final.
    fn q3(&self) {
        self.oracle
            .skip_label(&gdp(&self.env), &Q3, &symbol_short!("INITIAL"));
        self.propose("ADV", 34, ADV);
        self.propose("SECOND", 43, SECOND);
        self.pass(WINDOW);
    }

    fn pass(&self, seconds: u64) {
        let now = self.env.ledger().timestamp();
        self.env.ledger().set_timestamp(now + seconds);
    }

    fn challenge(&self, label: &str) {
        self.oracle.challenge(
            &Address::generate(&self.env),
            &gdp(&self.env),
            &Q3,
            &Symbol::new(&self.env, label),
            &BytesN::from_array(&self.env, &[1; 32]),
        );
    }

    fn asset(&self, name: &str) -> Asset {
        Asset::Other(Symbol::new(&self.env, name))
    }

    /// The last price of a name, in the oracle's units.
    fn last(&self, name: &str) -> Option<i128> {
        let p = self.feed.lastprice(&self.asset(name))?;
        assert_eq!(p.timestamp, tick(self.env.ledger().timestamp()));
        assert_eq!(p.price % TENTH, 0);
        Some(p.price / TENTH)
    }

    fn price(&self, name: &str, at: u64) -> Option<(i128, u64)> {
        let p = self.feed.price(&self.asset(name), &at)?;
        Some((p.price / TENTH, p.timestamp))
    }
}

// ---------------------------------------------------------------------------
// Answers
// ---------------------------------------------------------------------------

#[test]
fn a_name_carries_the_version() {
    let s = setup();
    s.q3();
    assert_eq!(s.last("20263_FIRST_PRINT"), Some(34));
    assert_eq!(s.last("20263_ADV"), Some(34));
    assert_eq!(s.last("20263_SECOND"), Some(43));
    // 4.3 in the units the interface reports.
    let second = s.feed.lastprice(&s.asset("20263_SECOND")).unwrap();
    assert_eq!(second.price, 430_000_000_000_000);
    assert_eq!((s.feed.decimals(), s.feed.resolution()), (14, 300));
    assert_eq!(s.feed.base(), s.asset("pct"));
}

#[test]
fn no_answer_until_the_oracles_is_final() {
    let s = setup();
    s.propose("ADV", 34, ADV);
    s.pass(WINDOW - 1);
    assert_eq!(s.last("20263_ADV"), None);
    assert_eq!(s.last("20263_FIRST_PRINT"), None);
    s.pass(1);
    assert_eq!(s.last("20263_ADV"), Some(34));
    assert_eq!(s.last("20263_FIRST_PRINT"), Some(34));
    assert_eq!(s.last("20263_SECOND"), None);
    assert_eq!(s.price("20263_SECOND", NOW), None);
    assert_eq!(s.feed.prices(&s.asset("20263_SECOND"), &5), None);
}

#[test]
fn a_challenged_estimate_has_no_answer_and_a_corrected_one_does() {
    let s = setup();
    let (series, adv) = (gdp(&s.env), symbol_short!("ADV"));
    s.propose("ADV", 43, ADV);
    s.challenge("ADV");
    s.pass(WINDOW);
    assert_eq!(s.last("20263_ADV"), None);
    s.oracle.resolve_dispute(&series, &Q3, &adv, &false);
    assert_eq!(s.last("20263_ADV"), None);
    s.propose("ADV", 34, ADV);
    s.pass(WINDOW);
    assert_eq!(s.last("20263_ADV"), Some(34));
    assert_eq!(s.last("20263_FIRST_PRINT"), Some(34));
}

#[test]
fn a_cancelled_estimate_has_no_answer_and_the_next_is_the_first_print() {
    let s = setup();
    s.oracle
        .skip_label(&gdp(&s.env), &Q3, &symbol_short!("ADV"));
    s.propose("INITIAL", 43, SECOND);
    s.pass(WINDOW);
    assert_eq!(s.last("20263_ADV"), None);
    assert_eq!(s.last("20263_FIRST_PRINT"), Some(43));
}

#[test]
fn an_estimate_has_a_price_at_every_tick_from_its_release() {
    let s = setup();
    s.q3();
    assert_eq!(s.price("20263_ADV", ADV - 1), None);
    assert_eq!(s.price("20263_ADV", ADV), Some((34, ADV)));
    assert_eq!(s.price("20263_ADV", ADV + TICK - 1), Some((34, ADV)));
    assert_eq!(s.price("20263_ADV", ADV + TICK), Some((34, ADV + TICK)));
    // A later estimate changes nothing about an earlier one.
    assert_eq!(s.price("20263_ADV", SECOND), Some((34, SECOND)));
    let now = s.env.ledger().timestamp();
    assert_eq!(s.price("20263_ADV", now), Some((34, tick(now))));
    assert_eq!(s.price("20263_ADV", now + 1), None);
    // Released a second into a tick: the first price is at the next one.
    s.propose("THIRD", 44, SECOND + DAY + 1);
    s.pass(WINDOW);
    let next = SECOND + DAY + TICK;
    assert_eq!(s.price("20263_THIRD", next - 1), None);
    assert_eq!(s.price("20263_THIRD", next), Some((44, next)));
}

#[test]
fn a_bare_quarter_answers_what_was_official_then() {
    let s = setup();
    s.q3();
    assert_eq!(s.price("20263", ADV - 1), None);
    assert_eq!(s.price("20263", ADV), Some((34, ADV)));
    assert_eq!(s.price("20263", SECOND - 1), Some((34, SECOND - TICK)));
    assert_eq!(s.price("20263", SECOND), Some((43, SECOND)));
    // The oracle answers "as of t" two days later, so there is no latest value.
    let now = s.env.ledger().timestamp();
    let settled = now - GRACE;
    assert_eq!(s.price("20263", settled), Some((43, tick(settled))));
    assert_eq!(s.price("20263", settled + TICK), None);
    assert_eq!(s.last("20263"), None);
    assert_eq!(s.feed.prices(&s.asset("20263"), &5), None);
}

#[test]
fn prices_go_back_tick_by_tick_to_the_release() {
    let s = setup();
    s.q3();
    let prices = |name: &str, n: u32| s.feed.prices(&s.asset(name), &n);
    let last = tick(s.env.ledger().timestamp());
    let times: StdVec<u64> = prices("20263_SECOND", 3)
        .unwrap()
        .iter()
        .map(|p| p.timestamp)
        .collect();
    assert_eq!(times, [last, last - TICK, last - 2 * TICK]);
    let all = prices("20263_SECOND", u32::MAX).unwrap();
    assert_eq!(all.len(), MAX_RECORDS);
    assert!(all.iter().all(|p| p.price == 43 * TENTH));
    assert_eq!(prices("20263_SECOND", 0), None);

    // Released an hour ago: twelve ticks, and the one it was released at.
    s.propose("THIRD", 44, last);
    s.pass(WINDOW);
    let all = prices("20263_THIRD", MAX_RECORDS).unwrap();
    assert_eq!(all.len(), 13);
    assert_eq!(all.last().unwrap().timestamp, last);
}

#[test]
fn growth_can_be_negative() {
    let s = setup();
    s.propose("ADV", -6, ADV);
    s.pass(WINDOW);
    assert_eq!(s.last("20263_ADV"), Some(-6));
}

#[test]
fn assets_lists_what_the_oracle_holds() {
    let s = setup();
    assert!(s.feed.assets().is_empty());
    let series = gdp(&s.env);
    let earlier = ADV - 200 * DAY;
    s.oracle.skip_label(&series, &20254, &symbol_short!("ADV"));
    s.propose_to(&series, 20254, "INITIAL", 14, earlier);
    s.propose_to(&series, 20261, "ADV", 20, earlier + 1);
    // Q2 is missing, so the list stops before Q3 until it is there.
    s.propose("ADV", 43, ADV);
    s.challenge("ADV");
    s.oracle
        .resolve_dispute(&series, &Q3, &symbol_short!("ADV"), &false);
    let start = [
        "20254",
        "20254_FIRST_PRINT",
        "20254_INITIAL",
        "20261",
        "20261_FIRST_PRINT",
        "20261_ADV",
    ];
    let names = || -> StdVec<Asset> { s.feed.assets().iter().collect() };
    let expect =
        |more: &[&str]| -> StdVec<Asset> { start.iter().chain(more).map(|n| s.asset(n)).collect() };
    assert_eq!(names(), expect(&[]));
    s.propose_to(&series, 20262, "ADV", 15, earlier + 2);
    // The only record of Q3 was voided, so it has nothing to list yet.
    let q2 = ["20262", "20262_FIRST_PRINT", "20262_ADV"];
    assert_eq!(names(), expect(&q2));
    s.propose("ADV", 34, ADV);
    let q3 = ["20263", "20263_FIRST_PRINT", "20263_ADV"];
    assert_eq!(names(), expect(&[q2, q3].concat()));
}

#[test]
fn a_monthly_series_without_decimals() {
    let s = setup();
    let env = &s.env;
    let jobs = Symbol::new(env, "US_PAYEMS_CHG");
    s.oracle.register_series(
        &jobs,
        &Symbol::new(env, "thousands"),
        &0,
        &labels(env, &["FIRST", "REV1", "REV2", "BENCH"]),
    );
    let feed = feed(env, &s.oracle, &jobs, 202512);
    let released = ADV - DAY;
    s.propose_to(&jobs, 202512, "FIRST", 147, released);
    s.propose_to(&jobs, 202512, "REV1", -13, released + 60);
    s.propose_to(&jobs, 202601, "FIRST", 14, released + 120);
    s.pass(WINDOW);
    let last = |name: &str| feed.lastprice(&s.asset(name)).map(|p| p.price);
    let one = 10i128.pow(DECIMALS);
    assert_eq!(last("202512_FIRST"), Some(147 * one));
    assert_eq!(last("202512_REV1"), Some(-13 * one));
    // The first print, and a label that happens to be called FIRST.
    assert_eq!(last("202512_FIRST_PRINT"), Some(147 * one));
    assert_eq!(last("202601_FIRST"), Some(14 * one));
    let listed: StdVec<Asset> = feed.assets().iter().collect();
    let names = [
        "202512",
        "202512_FIRST_PRINT",
        "202512_FIRST",
        "202512_REV1",
        "202601",
        "202601_FIRST_PRINT",
        "202601_FIRST",
    ];
    assert_eq!(listed, names.map(|n| s.asset(n)));
}

// ---------------------------------------------------------------------------
// Names and errors
// ---------------------------------------------------------------------------

/// SEP-40 asks for `None`, not an error, when a feed doesn't know an asset.
#[test]
fn an_unknown_name_has_no_answer() {
    let s = setup();
    s.q3();
    let now = s.env.ledger().timestamp();
    for name in [
        "BTC",
        "20263_FOURTH",
        "20263_second",
        "20263_",
        "20263__SECOND",
        "_SECOND",
        "20264_ADV",
        "20265_ADV",
        "20260_ADV",
        "202613_ADV",
        "202600_ADV",
        "020263_SECOND",
        "2026_SECOND",
        "4294987559_SECOND", // 20263 again after 32 bits
        "99999999999999999999_SECOND",
        "SECOND_20263",
        "",
    ] {
        assert_eq!(s.last(name), None, "{name}");
        assert_eq!(s.price(name, now), None, "{name}");
        assert_eq!(s.feed.prices(&s.asset(name), &3), None, "{name}");
    }
    let token = Asset::Stellar(Address::generate(&s.env));
    assert_eq!(s.feed.lastprice(&token), None);
}

#[test]
fn every_name_it_lists_parses_back() {
    let s = setup();
    let env = &s.env;
    let cfg = FeedContractClient::new(env, &s.feed.address).config();
    assert_eq!(cfg.oracle, s.oracle.address);
    for period in [10001, 20263, 99994, 100001, 202506, 999912] {
        for label in cfg.registered.labels.iter() {
            let Asset::Other(symbol) = name(env, period, symbol_ascii(env, &label).as_ref()) else {
                unreachable!()
            };
            assert_eq!(
                parse(env, &cfg, &symbol, 7),
                Some((period, Policy::Label(label)))
            );
        }
        let Asset::Other(bare) = name(env, period, b"") else {
            unreachable!()
        };
        assert_eq!(parse(env, &cfg, &bare, 7), Some((period, Policy::AsOf(7))));
        let Asset::Other(first) = name(env, period, FIRST_PRINT) else {
            unreachable!()
        };
        assert_eq!(
            parse(env, &cfg, &first, 7),
            Some((period, Policy::FirstPrint))
        );
    }
}

#[test]
fn periods_follow_each_other() {
    assert_eq!(next_period(20263), Some(20264));
    assert_eq!(next_period(20264), Some(20271));
    assert_eq!(next_period(202511), Some(202512));
    assert_eq!(next_period(202512), Some(202601));
    for p in [0, 2026, 20260, 20265, 202600, 202613, 1_000_000, u32::MAX] {
        assert_eq!(next_period(p), None, "{p}");
    }
}

/// Deploys a feed of a series with one label.
fn deploy(scale: u32, label: &str, first_period: u32) {
    let s = setup();
    let (series, unit) = (symbol_short!("S"), symbol_short!("pct"));
    s.oracle
        .register_series(&series, &unit, &scale, &labels(&s.env, &[label]));
    feed(&s.env, &s.oracle, &series, first_period);
}

#[test]
fn a_feed_needs_a_series_and_a_period_it_can_name() {
    deploy(14, "TWENTY_FIVE_CHARACTERS_OK", 20254);
    deploy(0, "ADV", 202512);
    for (scale, label, first_period, error) in [
        (15, "ADV", 20254, "Error(Contract, #1)"),
        (
            1,
            "TWENTY_SIX_CHARACTERS_LONG",
            20254,
            "Error(Contract, #1)",
        ),
        (1, "ADV", 20255, "Error(Contract, #2)"),
        (1, "ADV", 2026, "Error(Contract, #2)"),
    ] {
        let r = std::panic::catch_unwind(|| deploy(scale, label, first_period));
        let msg = *r.unwrap_err().downcast::<String>().unwrap();
        assert!(msg.contains(error), "{scale} {label} {first_period}: {msg}");
    }
}

#[test]
#[should_panic(expected = "Error(Contract, #1)")] // the oracle's SeriesUnknown
fn a_feed_needs_a_registered_series() {
    let s = setup();
    feed(&s.env, &s.oracle, &symbol_short!("NONE"), 20254);
}

// ---------------------------------------------------------------------------
// The feed says what the oracle says
// ---------------------------------------------------------------------------

proptest! {
    #![proptest_config(ProptestConfig::with_cases(48))]
    #[test]
    fn the_feed_says_what_the_oracle_says(
        // One entry per label: skipped, or a value released some days after the one before.
        steps in proptest::collection::vec((any::<bool>(), -99i128..=99, 1u64..=30), 4),
        proposed in 0usize..=4,
        challenged in proptest::option::of(0usize..4),
        wait in 0u64..2 * WINDOW,
        back in 0u64..130 * DAY,
    ) {
        let s = setup();
        let series = gdp(&s.env);
        let mut released_at = NOW - 120 * DAY;
        let all = ["ADV", "INITIAL", "SECOND", "THIRD"];
        for (i, (skip, value, days)) in steps.iter().take(proposed).enumerate() {
            released_at += days * DAY;
            if *skip {
                s.oracle.skip_label(&series, &Q3, &Symbol::new(&s.env, all[i]));
            } else {
                s.propose(all[i], *value, released_at);
                if challenged == Some(i) {
                    s.challenge(all[i]);
                }
            }
        }
        s.pass(wait);
        let now = s.env.ledger().timestamp();
        let says = |policy: Policy| match s.oracle.resolve(&series, &Q3, &policy) {
            Resolution::Ready(value, _, released_at) => Some((value, released_at)),
            _ => None,
        };
        let mut named: StdVec<(String, Policy)> = all
            .iter()
            .map(|l| (format!("20263_{l}"), Policy::Label(Symbol::new(&s.env, l))))
            .collect();
        named.push(("20263_FIRST_PRINT".into(), Policy::FirstPrint));
        let at = tick(now - back);
        for (name, policy) in named {
            let answer = says(policy);
            prop_assert_eq!(s.last(&name), answer.map(|(v, _)| v));
            let then = answer.filter(|(_, released_at)| *released_at <= at);
            prop_assert_eq!(s.price(&name, at), then.map(|(v, _)| (v, at)));
        }
        let as_of = says(Policy::AsOf(at));
        prop_assert_eq!(s.price("20263", at), as_of.map(|(v, _)| (v, at)));
    }
}

// ---------------------------------------------------------------------------
// A market written for token prices (fixtures/third-party/stellar-hedge)
// ---------------------------------------------------------------------------

mod guard {
    soroban_sdk::contractimport!(
        file = "../../fixtures/third-party/stellar-hedge/price_guard.wasm",
        sha256 = "fd7566a9e876b3f61717c41a88321e94c425917e1dc0bf38cf96b3ca3e70f329",
    );
}

mod market {
    soroban_sdk::contractimport!(
        file = "../../fixtures/third-party/stellar-hedge/market.wasm",
        sha256 = "5a67ab1f3ecd631edce11629b96a3a581719e0d86e47d126bb14e4ad64ee7e72",
    );
}

/// The published contracts with the settings of their author's script. The
/// guard reads each asset from its sources, here only the feed, and the market
/// asks the guard.
struct Theirs<'a> {
    s: &'a Setup,
    guard: guard::Client<'static>,
    market: market::Client<'static>,
    token: Address,
    yes: Address,
    no: Address,
}

const LOCK_GAP: u64 = 300;
const RESOLVE_WINDOW: u64 = 3_600;

impl Theirs<'_> {
    fn new(s: &Setup) -> Theirs<'_> {
        let env = &s.env;
        let token = env
            .register_stellar_asset_contract_v2(Address::generate(env))
            .address();
        let guard = env.register(guard::WASM, (Address::generate(env),));
        let config = market::Config {
            guard: guard.clone(),
            token: token.clone(),
            resolve_window: RESOLVE_WINDOW,
            price_tolerance: 600,
            min_lock_gap: LOCK_GAP,
            max_horizon: 400 * DAY,
        };
        let [yes, no] = [(); 2].map(|_| {
            let user = Address::generate(env);
            StellarAssetClient::new(env, &token).mint(&user, &1_000);
            user
        });
        Theirs {
            guard: guard::Client::new(env, &guard),
            market: market::Client::new(env, &env.register(market::WASM, (config,))),
            s,
            token,
            yes,
            no,
        }
    }

    /// Opens "above 4.0?" on one of the feed's names, with 120 staked on yes
    /// and 80 on no, waits until it can be resolved and returns its id.
    fn ask(&self, asset: &str, figure: &str) -> u64 {
        let env = &self.s.env;
        let asset = Symbol::new(env, asset);
        let source =
            guard::Source::Reflector(self.s.feed.address.clone(), Symbol::new(env, figure));
        let max_age = 900;
        self.guard.add_asset(
            &asset,
            &guard::AssetConfig {
                sources: Vec::from_array(env, [guard::SourceConfig { source, max_age }]),
                min_sources: 1,
                max_spread_bps: 50,
            },
        );
        let lock = env.ledger().timestamp() + 60;
        let above = market::Direction::Above;
        let id = self.market.create(
            &self.yes,
            &asset,
            &(40 * TENTH),
            &above,
            &lock,
            &(lock + LOCK_GAP),
        );
        self.market
            .deposit(&self.yes, &id, &market::Side::Yes, &120);
        self.market.deposit(&self.no, &id, &market::Side::No, &80);
        self.s.pass(60 + LOCK_GAP);
        id
    }

    fn balances(&self) -> (i128, i128) {
        let token = TokenClient::new(&self.s.env, &self.token);
        (token.balance(&self.yes), token.balance(&self.no))
    }
}

#[test]
fn a_market_written_for_token_prices_settles_on_each_estimate() {
    let s = setup();
    s.q3();
    let theirs = Theirs::new(&s);
    let first = theirs.ask("GDP_Q3_FIRST", "20263_FIRST_PRINT");
    let second = theirs.ask("GDP_Q3_SECOND", "20263_SECOND");
    assert_eq!(theirs.market.resolve(&first), market::Status::ResolvedNo);
    assert_eq!(theirs.market.resolve(&second), market::Status::ResolvedYes);
    let settled_at = |id: u64| theirs.market.get_market(&id).settle_price;
    assert_eq!(settled_at(first), 34 * TENTH);
    assert_eq!(settled_at(second), 43 * TENTH);
    // The same question and the same stakes: each side wins the pool once.
    assert_eq!(theirs.market.claim(&theirs.no, &first), 200);
    assert_eq!(theirs.market.claim(&theirs.yes, &second), 200);
    assert_eq!(theirs.balances(), (1_000 - 40, 1_000 + 40));
}

#[test]
fn that_market_refunds_everyone_when_the_estimate_is_challenged() {
    let s = setup();
    s.propose("ADV", 43, ADV);
    s.challenge("ADV");
    let theirs = Theirs::new(&s);
    let id = theirs.ask("GDP_Q3_FIRST", "20263_FIRST_PRINT");
    assert!(theirs.market.try_resolve(&id).is_err());
    s.pass(RESOLVE_WINDOW);
    theirs.market.void(&id);
    assert_eq!(theirs.market.claim(&theirs.yes, &id), 120);
    assert_eq!(theirs.market.claim(&theirs.no, &id), 80);
    assert_eq!(theirs.balances(), (1_000, 1_000));
}
