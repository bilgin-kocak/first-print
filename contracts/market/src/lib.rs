#![no_std]
//! First Print market (SPEC §5.2, PLAN C12): a binary pari-mutuel market on
//! one oracle resolution. It exists to show a consumer settling on the
//! oracle; it is a demo, not a trading venue.
//!
//! Some contract functions have `//` comments. A `///` one would become part of
//! the wasm, and this source has to build the deployed one.

use fp_types::{OracleClient, Policy, Resolution};
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, Env,
    String, Symbol,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    InvalidTerms = 1,
    InvalidAmount = 2,
    BettingClosed = 3,
    AlreadySettled = 4,
    NotReady = 5,
    NotSettled = 6,
    NothingToClaim = 7,
    AlreadyClaimed = 8,
    ScaleMismatch = 9,
    SeriesUnknown = 10,
    LabelNotAllowed = 11,
    MarketNotFound = 12,
    OracleError = 13,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Side {
    Yes,
    No,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Cmp {
    Gt,
    Gte,
    Lt,
    Lte,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum State {
    Open,
    Resolved(Side),
    Void,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Terms {
    pub oracle: Address,
    pub series: Symbol,
    pub period: u32,
    pub policy: Policy,
    pub cmp: Cmp,
    /// Scaled like the series values: 43 is 4.3 % at scale 1.
    pub threshold: i128,
    /// Must equal the series' scale in the oracle.
    pub scale: u32,
    pub token: Address,
    pub betting_closes_at: u64,
    /// A market still `Pending` at this time settles as void.
    pub resolve_by: u64,
    pub question: String,
}

/// What the oracle said when the market settled.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum OracleAnswer {
    /// Not settled yet.
    NotAsked,
    /// The oracle call failed after `resolve_by`, so the market is void.
    Failed,
    Answered(Resolution),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Market {
    pub creator: Address,
    pub terms: Terms,
    pub yes_pool: i128,
    pub no_pool: i128,
    pub state: State,
    pub answer: OracleAnswer,
    pub settled_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct Position {
    pub yes: i128,
    pub no: i128,
    pub claimed: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MarketConfig {
    pub oracle: Address,
    pub token: Address,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Config,
    NextId,
    Market(u64),
    Position(u64, Address),
}

// TTLs as in the oracle: extended to 120 days once below 30 (PLAN C11).
pub const DAY_LEDGERS: u32 = 17_280;
pub const TTL_THRESHOLD: u32 = 30 * DAY_LEDGERS;
pub const TTL_EXTEND_TO: u32 = 120 * DAY_LEDGERS;
pub const MAX_QUESTION_LEN: u32 = 200;

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Created {
    #[topic]
    pub id: u64,
    pub creator: Address,
    pub series: Symbol,
    pub period: u32,
    pub policy: Policy,
    pub cmp: Cmp,
    pub threshold: i128,
    pub betting_closes_at: u64,
    pub resolve_by: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Bet {
    #[topic]
    pub id: u64,
    #[topic]
    pub user: Address,
    pub side: Side,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Settled {
    #[topic]
    pub id: u64,
    pub state: State,
    pub answer: OracleAnswer,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Claimed {
    #[topic]
    pub id: u64,
    #[topic]
    pub user: Address,
    pub amount: i128,
}

fn ensure(ok: bool, e: Error) -> Result<(), Error> {
    if ok {
        Ok(())
    } else {
        Err(e)
    }
}

fn bump_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

// The constructor stores the config and `NextId`, and nothing removes them, so
// no `unwrap` in this file can fail.
fn config(env: &Env) -> MarketConfig {
    env.storage().instance().get(&DataKey::Config).unwrap()
}

fn load_market(env: &Env, id: u64) -> Result<Market, Error> {
    let key = DataKey::Market(id);
    let p = env.storage().persistent();
    let m = p.get(&key).ok_or(Error::MarketNotFound)?;
    p.extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
    Ok(m)
}

fn save_market(env: &Env, id: u64, m: &Market) {
    let key = DataKey::Market(id);
    let p = env.storage().persistent();
    p.set(&key, m);
    p.extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

fn load_position(env: &Env, id: u64, user: &Address) -> Option<Position> {
    let key = DataKey::Position(id, user.clone());
    let p = env.storage().persistent();
    let pos = p.get(&key)?;
    p.extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
    Some(pos)
}

fn save_position(env: &Env, id: u64, user: &Address, pos: &Position) {
    let key = DataKey::Position(id, user.clone());
    let p = env.storage().persistent();
    p.set(&key, pos);
    p.extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

/// Does `value cmp threshold` hold? A true comparison means YES wins.
pub fn compare(value: i128, cmp: Cmp, threshold: i128) -> bool {
    match cmp {
        Cmp::Gt => value > threshold,
        Cmp::Gte => value >= threshold,
        Cmp::Lt => value < threshold,
        Cmp::Lte => value <= threshold,
    }
}

/// The settled state for a resolution, or `None` while it should wait.
pub fn outcome(
    resolution: &Resolution,
    terms: &Terms,
    yes_pool: i128,
    no_pool: i128,
    now: u64,
) -> Option<State> {
    match resolution {
        Resolution::Ready(value, _, _) => {
            let side = if compare(*value, terms.cmp, terms.threshold) {
                Side::Yes
            } else {
                Side::No
            };
            let winning = match side {
                Side::Yes => yes_pool,
                Side::No => no_pool,
            };
            Some(if winning == 0 {
                State::Void
            } else {
                State::Resolved(side)
            })
        }
        Resolution::Unavailable => Some(State::Void),
        Resolution::Pending if now >= terms.resolve_by => Some(State::Void),
        Resolution::Pending => None,
    }
}

/// What `pos` receives from a settled market: winners share the whole pool
/// pro rata (rounded down), a void market refunds every stake.
pub fn payout(state: State, yes_pool: i128, no_pool: i128, pos: &Position) -> i128 {
    match state {
        State::Open => 0,
        State::Void => pos.yes + pos.no,
        State::Resolved(side) => {
            let (stake, winning) = match side {
                Side::Yes => (pos.yes, yes_pool),
                Side::No => (pos.no, no_pool),
            };
            if stake == 0 {
                0
            } else {
                // Fits an i128: the token is XLM, whose supply fits an i64, so
                // the product stays below 2^126. With another token an overflow
                // would trap (`overflow-checks`), never pay a wrong amount.
                // `winning` includes this stake, so it isn't zero.
                stake * (yes_pool + no_pool) / winning
            }
        }
    }
}

#[contract]
pub struct MarketContract;

#[contractimpl]
impl MarketContract {
    /// Binds the official oracle and the betting token (PLAN C12).
    pub fn __constructor(env: Env, oracle: Address, token: Address) {
        env.storage()
            .instance()
            .set(&DataKey::Config, &MarketConfig { oracle, token });
        env.storage().instance().set(&DataKey::NextId, &0u64);
        bump_instance(&env);
    }

    // The creator signs. Returns the market's id. Refuses another oracle or
    // token than the constructor's, a close that isn't in the future or is after
    // `resolve_by`, and a question that is empty or over 200 bytes
    // (`InvalidTerms`). Refuses a series that the oracle doesn't have
    // (`SeriesUnknown`), and a scale (`ScaleMismatch`) or a label
    // (`LabelNotAllowed`) that isn't the series'.
    pub fn create(env: Env, creator: Address, terms: Terms) -> Result<u64, Error> {
        bump_instance(&env);
        creator.require_auth();
        let cfg = config(&env);
        let now = env.ledger().timestamp();
        ensure(
            terms.oracle == cfg.oracle
                && terms.token == cfg.token
                && now < terms.betting_closes_at
                && terms.betting_closes_at <= terms.resolve_by
                && !terms.question.is_empty()
                && terms.question.len() <= MAX_QUESTION_LEN,
            Error::InvalidTerms,
        )?;
        let oracle = OracleClient::new(&env, &cfg.oracle);
        let series = match oracle.try_series(&terms.series) {
            Ok(Ok(s)) => s,
            _ => return Err(Error::SeriesUnknown),
        };
        ensure(series.scale == terms.scale, Error::ScaleMismatch)?;
        if let Policy::Label(l) = &terms.policy {
            ensure(series.labels.contains(l), Error::LabelNotAllowed)?;
        }

        let id: u64 = env.storage().instance().get(&DataKey::NextId).unwrap();
        env.storage().instance().set(&DataKey::NextId, &(id + 1));
        let market = Market {
            creator: creator.clone(),
            terms: terms.clone(),
            yes_pool: 0,
            no_pool: 0,
            state: State::Open,
            answer: OracleAnswer::NotAsked,
            settled_at: 0,
        };
        save_market(&env, id, &market);
        Created {
            id,
            creator,
            series: terms.series,
            period: terms.period,
            policy: terms.policy,
            cmp: terms.cmp,
            threshold: terms.threshold,
            betting_closes_at: terms.betting_closes_at,
            resolve_by: terms.resolve_by,
        }
        .publish(&env);
        Ok(id)
    }

    // The user signs, and `amount` moves from them into the contract. They may
    // bet again, also on the other side. Refuses an amount below 1
    // (`InvalidAmount`), an unknown market (`MarketNotFound`) and every bet
    // from `betting_closes_at` on (`BettingClosed`). When the token refuses, its
    // code comes back: 10, too little balance, reads as `SeriesUnknown` here.
    pub fn bet(env: Env, user: Address, id: u64, side: Side, amount: i128) -> Result<(), Error> {
        bump_instance(&env);
        user.require_auth();
        ensure(amount > 0, Error::InvalidAmount)?;
        let mut m = load_market(&env, id)?;
        ensure(
            m.state == State::Open && env.ledger().timestamp() < m.terms.betting_closes_at,
            Error::BettingClosed,
        )?;
        // Taking the money before storing the bet is safe. The host refuses a
        // call back into a contract that is still running, and a failure
        // further down undoes the transfer.
        token::Client::new(&env, &m.terms.token).transfer(
            &user,
            env.current_contract_address(),
            &amount,
        );
        let mut pos = load_position(&env, id, &user).unwrap_or_default();
        match side {
            Side::Yes => {
                pos.yes += amount;
                m.yes_pool += amount;
            }
            Side::No => {
                pos.no += amount;
                m.no_pool += amount;
            }
        }
        save_position(&env, id, &user, &pos);
        save_market(&env, id, &m);
        Bet {
            id,
            user,
            side,
            amount,
        }
        .publish(&env);
        Ok(())
    }

    /// Anyone may settle once betting has closed. `Pending` before
    /// `resolve_by` returns `NotReady`; after it the market is void.
    pub fn settle(env: Env, id: u64) -> Result<State, Error> {
        bump_instance(&env);
        let mut m = load_market(&env, id)?;
        ensure(m.state == State::Open, Error::AlreadySettled)?;
        let now = env.ledger().timestamp();
        ensure(now >= m.terms.betting_closes_at, Error::NotReady)?;
        let oracle = OracleClient::new(&env, &m.terms.oracle);
        let answer = match oracle.try_resolve(&m.terms.series, &m.terms.period, &m.terms.policy) {
            Ok(Ok(r)) => OracleAnswer::Answered(r),
            _ if now >= m.terms.resolve_by => OracleAnswer::Failed,
            _ => return Err(Error::OracleError),
        };
        let state = match &answer {
            OracleAnswer::Answered(r) => {
                outcome(r, &m.terms, m.yes_pool, m.no_pool, now).ok_or(Error::NotReady)?
            }
            _ => State::Void,
        };
        m.state = state;
        m.answer = answer.clone();
        m.settled_at = now;
        save_market(&env, id, &m);
        Settled { id, state, answer }.publish(&env);
        Ok(state)
    }

    // The user signs, and is paid their share of the pool or their refund.
    // Returns the amount. Refuses an unknown market (`MarketNotFound`), one that
    // isn't settled (`NotSettled`), a second claim (`AlreadyClaimed`), and a
    // user who never bet or bet only on the losing side (`NothingToClaim`).
    pub fn claim(env: Env, user: Address, id: u64) -> Result<i128, Error> {
        bump_instance(&env);
        user.require_auth();
        let m = load_market(&env, id)?;
        ensure(m.state != State::Open, Error::NotSettled)?;
        let mut pos = load_position(&env, id, &user).ok_or(Error::NothingToClaim)?;
        ensure(!pos.claimed, Error::AlreadyClaimed)?;
        let amount = payout(m.state, m.yes_pool, m.no_pool, &pos);
        ensure(amount > 0, Error::NothingToClaim)?;
        pos.claimed = true;
        save_position(&env, id, &user, &pos);
        token::Client::new(&env, &m.terms.token).transfer(
            &env.current_contract_address(),
            &user,
            &amount,
        );
        Claimed { id, user, amount }.publish(&env);
        Ok(amount)
    }

    // -- reads, which nobody has to sign -------------------------------------

    // The terms, both pools, the state and the oracle's answer, or
    // `MarketNotFound`.
    pub fn market(env: Env, id: u64) -> Result<Market, Error> {
        bump_instance(&env);
        load_market(&env, id)
    }

    // The user's bets, and whether they have claimed. All zero for a user
    // without a bet and for an unknown market.
    pub fn position(env: Env, id: u64, user: Address) -> Position {
        bump_instance(&env);
        load_position(&env, id, &user).unwrap_or_default()
    }

    // Ids start at 0, so this is also the id of the next market.
    pub fn market_count(env: Env) -> u64 {
        bump_instance(&env);
        env.storage().instance().get(&DataKey::NextId).unwrap()
    }

    // The oracle and the token of every market here.
    pub fn config(env: Env) -> MarketConfig {
        bump_instance(&env);
        config(&env)
    }
}

#[cfg(test)]
mod test;
