#![no_std]
//! The oracle through SEP-40, Stellar's draft standard for price oracles.
//!
//! Contracts that read prices on Stellar already speak SEP-40, the interface
//! Reflector answers. It asks for an asset and has no word for which version
//! of a figure is meant. Here the version is part of the asset's name, so a
//! contract written for any SEP-40 oracle can settle on one named estimate
//! with nothing changed in its code:
//!
//! | Asset | Answer |
//! |---|---|
//! | `20263_SECOND` | the second estimate of Q3 2026; any label of the series works |
//! | `20263_FIRST_PRINT` | the first print of Q3 2026 |
//! | `20263`, through `price(asset, t)` | the figure that was official at `t` |
//!
//! SEP-40 wants a price at every tick, and a published estimate never changes,
//! so an estimate has the same price at every tick from its release on.
//!
//! The answer is `None`, never a guess, until the oracle's own answer is final
//! and for any name the series doesn't have. A bare quarter has no last price
//! either: the oracle answers "as of t" only `as_of_grace` later, so no
//! contract settles on "whatever is latest" by accident.
//!
//! The contract has no admin, holds no money and can't be upgraded: nobody can
//! change what a name stands for.

use fp_types::{symbol_ascii, OracleClient, Policy, Resolution, SeriesConfig, Status, Vintage};
use soroban_sdk::{
    contract, contractclient, contracterror, contractimpl, contracttype, symbol_short, Address,
    Env, Symbol, Vec,
};

/// Reflector's decimals and tick, so a contract written for it reads the same
/// units here.
pub const DECIMALS: u32 = 14;
pub const RESOLUTION: u32 = 300;
/// The most records `prices` returns.
pub const MAX_RECORDS: u32 = 20;

/// Asks for the first print of a period instead of one of the series' labels.
const FIRST_PRINT: &[u8] = b"FIRST_PRINT";
/// A name is at most 32 characters: six digits, `_` and a label.
const MAX_LABEL: usize = 25;

// TTLs as in the oracle: extended to 120 days once below 30 (PLAN C11).
pub const DAY_LEDGERS: u32 = 17_280;
pub const TTL_THRESHOLD: u32 = 30 * DAY_LEDGERS;
pub const TTL_EXTEND_TO: u32 = 120 * DAY_LEDGERS;
const CONFIG: Symbol = symbol_short!("CONFIG");

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// The series has more decimals than the feed, or a label too long for a name.
    InvalidSeries = 1,
    /// Not `YYYYQ` or `YYYYMM`.
    InvalidPeriod = 2,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub oracle: Address,
    pub series: Symbol,
    /// Where `assets` starts its list. Earlier periods can still be asked for.
    pub first_period: u32,
    /// The oracle's entry for the series, which can't change once registered.
    pub registered: SeriesConfig,
}

// ---------------------------------------------------------------------------
// SEP-40, as in https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0040.md
// ---------------------------------------------------------------------------

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Asset {
    Stellar(Address),
    Other(Symbol),
}

#[contractclient(name = "PriceFeedClient")]
pub trait PriceFeedTrait {
    /// Return the base asset the price is reported in
    fn base(env: Env) -> Asset;

    /// Return all assets quoted by the price feed
    fn assets(env: Env) -> Vec<Asset>;

    /// Return the number of decimals for all assets quoted by the oracle
    fn decimals(env: Env) -> u32;

    /// Return default tick period timeframe (in seconds)
    fn resolution(env: Env) -> u32;

    /// Get price in base asset at specific timestamp
    fn price(env: Env, asset: Asset, timestamp: u64) -> Option<PriceData>;

    /// Get last N price records
    fn prices(env: Env, asset: Asset, records: u32) -> Option<Vec<PriceData>>;

    /// Get the most recent price for an asset
    fn lastprice(env: Env, asset: Asset) -> Option<PriceData>;
}

/// The oracle function `assets` needs on top of `fp_types::OracleInterface`.
#[contractclient(name = "RecordsClient")]
pub trait Records {
    fn vintages(env: Env, series: Symbol, period: u32) -> Vec<Vintage>;
}

// ---------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------

/// The period after `p`, or `None` when `p` is no quarter (`YYYYQ`) or month
/// (`YYYYMM`).
fn next_period(p: u32) -> Option<u32> {
    match (p, p % 10, p % 100) {
        (10_000..=99_999, 1..=3, _) | (100_000..=999_999, _, 1..=11) => Some(p + 1),
        (10_000..=99_999, 4, _) => Some(p + 7),
        (100_000..=999_999, _, 12) => Some(p + 89),
        _ => None,
    }
}

/// `20263` and `SECOND` make `20263_SECOND`; without a version, `20263`.
fn name(env: &Env, period: u32, version: &[u8]) -> Asset {
    let mut buf = [0u8; 32];
    let mut len = if period > 99_999 { 6 } else { 5 };
    let mut rest = period;
    for digit in buf[..len].iter_mut().rev() {
        *digit = b'0' + (rest % 10) as u8;
        rest /= 10;
    }
    if !version.is_empty() {
        buf[len] = b'_';
        buf[len + 1..len + 1 + version.len()].copy_from_slice(version);
        len += 1 + version.len();
    }
    Asset::Other(Symbol::new(env, core::str::from_utf8(&buf[..len]).unwrap()))
}

/// The period and policy a name asks the oracle for. A bare period asks for
/// the figure as of `at`. `None` for a name the series doesn't have.
fn parse(env: &Env, cfg: &Config, name: &Symbol, at: u64) -> Option<(u32, Policy)> {
    let text = symbol_ascii(env, name);
    let text: &[u8] = text.as_ref();
    let (digits, version) = match text.iter().position(|c| *c == b'_') {
        Some(i) => (&text[..i], Some(&text[i + 1..])),
        None => (text, None),
    };
    // One name for each figure: 020263 is not another way to write 20263.
    if digits.first() == Some(&b'0') {
        return None;
    }
    let period: u32 = core::str::from_utf8(digits).ok()?.parse().ok()?;
    next_period(period)?;
    let policy = match version {
        None => Policy::AsOf(at),
        Some(FIRST_PRINT) => Policy::FirstPrint,
        Some(label) => {
            let label = Symbol::new(env, core::str::from_utf8(label).ok()?);
            if !cfg.registered.labels.contains(&label) {
                return None;
            }
            Policy::Label(label)
        }
    };
    Some((period, policy))
}

// ---------------------------------------------------------------------------
// Answers
// ---------------------------------------------------------------------------

/// Start of the tick that `t` falls in.
fn tick(t: u64) -> u64 {
    t - t % RESOLUTION as u64
}

fn config(env: &Env) -> Config {
    let storage = env.storage().instance();
    storage.extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
    storage.get(&CONFIG).unwrap()
}

/// The figure `asset` stands for at the tick `at`, with the feed's decimals,
/// and when it was released.
fn figure(env: &Env, asset: &Asset, at: u64) -> Option<(i128, u64)> {
    let cfg = config(env);
    let Asset::Other(name) = asset else {
        return None;
    };
    let (period, policy) = parse(env, &cfg, name, at)?;
    let oracle = OracleClient::new(env, &cfg.oracle);
    match oracle.try_resolve(&cfg.series, &period, &policy) {
        Ok(Ok(Resolution::Ready(value, _, released_at))) if released_at <= at => {
            let unit = 10i128.pow(DECIMALS - cfg.registered.scale);
            Some((value.checked_mul(unit)?, released_at))
        }
        _ => None,
    }
}

#[contract]
pub struct FeedContract;

#[contractimpl]
impl FeedContract {
    /// Shows one series of one oracle. `first_period` is where `assets` starts.
    pub fn __constructor(
        env: Env,
        oracle: Address,
        series: Symbol,
        first_period: u32,
    ) -> Result<(), Error> {
        let registered = OracleClient::new(&env, &oracle).series(&series);
        let fits = |label: Symbol| {
            let label = symbol_ascii(&env, &label);
            AsRef::<[u8]>::as_ref(&label).len() <= MAX_LABEL
        };
        if registered.scale > DECIMALS || !registered.labels.iter().all(fits) {
            return Err(Error::InvalidSeries);
        }
        next_period(first_period).ok_or(Error::InvalidPeriod)?;
        let cfg = Config {
            oracle,
            series,
            first_period,
            registered,
        };
        env.storage().instance().set(&CONFIG, &cfg);
        Ok(())
    }

    pub fn config(env: Env) -> Config {
        config(&env)
    }
}

#[contractimpl]
impl PriceFeedTrait for FeedContract {
    /// The series' unit, such as `pct`.
    fn base(env: Env) -> Asset {
        Asset::Other(config(&env).registered.unit)
    }

    /// Every name the oracle holds a record for, period by period: the bare
    /// period, its first print and each label. The record can still be inside
    /// its challenge window.
    fn assets(env: Env) -> Vec<Asset> {
        let cfg = config(&env);
        let records = RecordsClient::new(&env, &cfg.oracle);
        let mut names = Vec::new(&env);
        let mut next = Some(cfg.first_period);
        while let Some(period) = next {
            let vintages = records.vintages(&cfg.series, &period);
            // The list ends at the first period without a record.
            if vintages.is_empty() {
                break;
            }
            let live = vintages.iter().filter(|v| v.status != Status::Voided);
            for (i, v) in live.enumerate() {
                if i == 0 {
                    names.push_back(name(&env, period, b""));
                    names.push_back(name(&env, period, FIRST_PRINT));
                }
                let label = symbol_ascii(&env, &v.input.label);
                names.push_back(name(&env, period, label.as_ref()));
            }
            next = next_period(period);
        }
        names
    }

    fn decimals(_env: Env) -> u32 {
        DECIMALS
    }

    fn resolution(_env: Env) -> u32 {
        RESOLUTION
    }

    fn price(env: Env, asset: Asset, timestamp: u64) -> Option<PriceData> {
        if timestamp > env.ledger().timestamp() {
            return None;
        }
        let timestamp = tick(timestamp);
        let (price, _) = figure(&env, &asset, timestamp)?;
        Some(PriceData { price, timestamp })
    }

    /// Newest first, back to the figure's release and at most `MAX_RECORDS`.
    fn prices(env: Env, asset: Asset, records: u32) -> Option<Vec<PriceData>> {
        let last = tick(env.ledger().timestamp());
        let (price, released_at) = figure(&env, &asset, last)?;
        let mut out = Vec::new(&env);
        for k in 0..records.min(MAX_RECORDS) as u64 {
            let timestamp = last - k * RESOLUTION as u64;
            if timestamp < released_at {
                break;
            }
            out.push_back(PriceData { price, timestamp });
        }
        (!out.is_empty()).then_some(out)
    }

    fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        let now = env.ledger().timestamp();
        Self::price(env, asset, now)
    }
}

#[cfg(test)]
mod test;
