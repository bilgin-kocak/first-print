#![no_std]
//! Revision cover: a First Print consumer that pays when a later official
//! figure changes an answer.
//!
//! Markets pay on the first figure, and the next estimate can turn their
//! answer around. A writer offers cover on one question at a fixed price and
//! pays in the most it can lose. Buyers pay the price. If a later version
//! answers the question the other way, each gets what they covered, and if
//! not, the writer keeps the price. A feed that holds only the latest value
//! can't settle this: it takes the answers of two versions.
//!
//! An example, not a product: the writer sets the price once, and cover can't
//! be sold on.

/// First Print's interface. In a contract of your own, copy the file next to
/// this one and write `mod first_print;`.
#[path = "../../first_print.rs"]
pub mod first_print;

use first_print::{FirstPrintClient, Policy, Resolution};
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, Env,
    IntoVal, Symbol, Val, Vec,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    InvalidTerms = 1,
    OfferUnknown = 2,
    InvalidAmount = 3,
    SalesClosed = 4,
    /// More than the writer still has to sell.
    SoldOut = 5,
    /// Somebody could still buy.
    SalesOpen = 6,
    NotFinalYet = 7,
    AlreadySettled = 8,
    NotSettled = 9,
    /// This account bought nothing, has been paid, or has nothing to get.
    NothingToPay = 10,
}

/// "Above" and "at least" are enough: "at most" and "below" are their
/// opposites, so they change whenever these do.
#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum Cmp {
    Gt,
    Gte,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Terms {
    pub oracle: Address,
    pub series: Symbol,
    /// 20263 is Q3 2026, 202506 is June 2025.
    pub period: u32,
    pub cmp: Cmp,
    pub threshold: i128,
    /// How many decimals the threshold has. Must be the series' own scale.
    pub scale: u32,
    /// The version that the covered answer was paid on, such as FirstPrint.
    pub paid_on: Policy,
    /// The versions that can change it, such as Label("REV1") and Label("REV2").
    pub later: Vec<Policy>,
    pub writer: Address,
    pub token: Address,
    /// The most cover this offer sells. The writer pays it in at the start.
    pub limit: i128,
    /// What 1 unit of cover costs, in basis points of it.
    pub price_bps: i128,
    /// Close before the figure is out: whoever knows it knows what cover is worth.
    pub sales_close_at: u64,
    /// If the answers aren't in by then, everyone gets their money back.
    pub fallback_at: u64,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum Outcome {
    /// `settle` hasn't run yet.
    Open,
    /// A later version answers the question the other way: cover pays.
    Changed,
    /// Every later version gives the same answer: the writer keeps the price.
    Stood,
    /// A version is missing, so nobody won.
    Refund,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Offer {
    pub terms: Terms,
    /// Cover sold so far, and what its buyers paid for it.
    pub sold: i128,
    pub premiums: i128,
    pub outcome: Outcome,
    /// Whether the writer has been paid out.
    pub writer_paid: bool,
}

/// What one account has bought.
#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct Cover {
    pub amount: i128,
    pub premium: i128,
    pub paid: bool,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Count,
    Offer(u64),
    Cover(u64, Address),
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Opened {
    #[topic]
    pub id: u64,
    pub writer: Address,
    pub limit: i128,
    pub price_bps: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Bought {
    #[topic]
    pub id: u64,
    pub buyer: Address,
    pub amount: i128,
    pub premium: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Settled {
    #[topic]
    pub id: u64,
    pub outcome: Outcome,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Paid {
    #[topic]
    pub id: u64,
    pub to: Address,
    pub amount: i128,
}

// Each write extends an entry to 120 days once below 30. A read does not (PLAN C11).
pub const DAY_LEDGERS: u32 = 17_280;
pub const TTL_THRESHOLD: u32 = 30 * DAY_LEDGERS;
pub const TTL_EXTEND_TO: u32 = 120 * DAY_LEDGERS;
const BPS: i128 = 10_000;

// BEGIN readme
/// The answer one version gives, or where the cover stands without it.
fn answer(env: &Env, t: &Terms, version: &Policy) -> Result<bool, Outcome> {
    let oracle = FirstPrintClient::new(env, &t.oracle);
    match oracle.resolve(&t.series, &t.period, version) {
        Resolution::Ready(value, ..) => Ok(match t.cmp {
            Cmp::Gt => value > t.threshold,
            Cmp::Gte => value >= t.threshold,
        }),
        Resolution::Pending if env.ledger().timestamp() < t.fallback_at => Err(Outcome::Open),
        _ => Err(Outcome::Refund),
    }
}

/// Whether a later version changes the answer that was paid.
fn compare(env: &Env, t: &Terms) -> Outcome {
    let paid = match answer(env, t, &t.paid_on) {
        Ok(yes) => yes,
        Err(missing) => return missing,
    };
    let mut outcome = Outcome::Stood;
    for version in t.later.iter() {
        match answer(env, t, &version) {
            // One change is enough, whatever the other versions say.
            Ok(yes) if yes != paid => return Outcome::Changed,
            // While a version is still to come, it can change the answer.
            Err(missing) if outcome != Outcome::Open => outcome = missing,
            _ => {}
        }
    }
    outcome
}
// END readme

fn load_offer(env: &Env, id: u64) -> Result<Offer, Error> {
    let offer = env.storage().persistent().get(&DataKey::Offer(id));
    offer.ok_or(Error::OfferUnknown)
}

fn load_cover(env: &Env, id: u64, buyer: &Address) -> Cover {
    let key = DataKey::Cover(id, buyer.clone());
    env.storage().persistent().get(&key).unwrap_or_default()
}

fn save<T: IntoVal<Env, Val>>(env: &Env, key: &DataKey, value: &T) {
    let storage = env.storage();
    storage.persistent().set(key, value);
    storage
        .persistent()
        .extend_ttl(key, TTL_THRESHOLD, TTL_EXTEND_TO);
    storage.instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

/// Pays `amount` out of an offer.
fn pay(env: &Env, id: u64, token: &Address, to: Address, amount: i128) -> i128 {
    token::Client::new(env, token).transfer(&env.current_contract_address(), &to, &amount);
    Paid { id, to, amount }.publish(env);
    amount
}

#[contract]
pub struct CoverContract;

#[contractimpl]
impl CoverContract {
    /// Offers cover on one question and returns the offer's id. The writer
    /// signs and pays in the limit.
    pub fn open(env: Env, terms: Terms) -> Result<u64, Error> {
        let oracle = FirstPrintClient::new(&env, &terms.oracle);
        if terms.limit <= 0
            || !(1..BPS).contains(&terms.price_bps)
            || terms.later.is_empty()
            || terms.later.contains(&terms.paid_on)
            || terms.sales_close_at <= env.ledger().timestamp()
            || terms.fallback_at < terms.sales_close_at
            || oracle.series(&terms.series).scale != terms.scale
        {
            return Err(Error::InvalidTerms);
        }
        terms.writer.require_auth();
        // Asks once now, so a policy the oracle can't answer (an unknown
        // label) fails here and not when the money is due.
        for policy in terms.later.iter().chain([terms.paid_on.clone()]) {
            oracle.resolve(&terms.series, &terms.period, &policy);
        }
        let token = token::Client::new(&env, &terms.token);
        token.transfer(&terms.writer, env.current_contract_address(), &terms.limit);
        let id: u64 = env.storage().instance().get(&DataKey::Count).unwrap_or(0);
        env.storage().instance().set(&DataKey::Count, &(id + 1));
        Opened {
            id,
            writer: terms.writer.clone(),
            limit: terms.limit,
            price_bps: terms.price_bps,
        }
        .publish(&env);
        let offer = Offer {
            terms,
            sold: 0,
            premiums: 0,
            outcome: Outcome::Open,
            writer_paid: false,
        };
        save(&env, &DataKey::Offer(id), &offer);
        Ok(id)
    }

    /// Buys cover and returns what it cost, rounded up. The buyer signs and
    /// can buy more later.
    pub fn buy(env: Env, buyer: Address, id: u64, amount: i128) -> Result<i128, Error> {
        buyer.require_auth();
        let mut offer = load_offer(&env, id)?;
        let t = offer.terms.clone();
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        if env.ledger().timestamp() >= t.sales_close_at || offer.outcome != Outcome::Open {
            return Err(Error::SalesClosed);
        }
        if amount > t.limit - offer.sold {
            return Err(Error::SoldOut);
        }
        let premium = (amount * t.price_bps + BPS - 1) / BPS;
        token::Client::new(&env, &t.token).transfer(
            &buyer,
            env.current_contract_address(),
            &premium,
        );
        offer.sold += amount;
        offer.premiums += premium;
        save(&env, &DataKey::Offer(id), &offer);
        let mut cover = load_cover(&env, id, &buyer);
        cover.amount += amount;
        cover.premium += premium;
        save(&env, &DataKey::Cover(id, buyer.clone()), &cover);
        Bought {
            id,
            buyer,
            amount,
            premium,
        }
        .publish(&env);
        Ok(premium)
    }

    /// Fixes the outcome once nobody can buy any more and the answers are in.
    /// Anyone may call it.
    pub fn settle(env: Env, id: u64) -> Result<Outcome, Error> {
        let mut offer = load_offer(&env, id)?;
        if offer.outcome != Outcome::Open {
            return Err(Error::AlreadySettled);
        }
        let t = &offer.terms;
        if offer.sold < t.limit && env.ledger().timestamp() < t.sales_close_at {
            return Err(Error::SalesOpen);
        }
        let outcome = compare(&env, t);
        if outcome == Outcome::Open {
            return Err(Error::NotFinalYet);
        }
        offer.outcome = outcome;
        save(&env, &DataKey::Offer(id), &offer);
        Settled { id, outcome }.publish(&env);
        Ok(outcome)
    }

    /// Pays a buyer what a settled offer owes them. Anyone may call it, and
    /// the money goes to the buyer.
    pub fn pay_buyer(env: Env, id: u64, buyer: Address) -> Result<i128, Error> {
        let offer = load_offer(&env, id)?;
        let mut cover = load_cover(&env, id, &buyer);
        let owed = match offer.outcome {
            Outcome::Open => return Err(Error::NotSettled),
            Outcome::Changed => cover.amount,
            Outcome::Stood => 0,
            Outcome::Refund => cover.premium,
        };
        if owed == 0 || cover.paid {
            return Err(Error::NothingToPay);
        }
        cover.paid = true;
        save(&env, &DataKey::Cover(id, buyer.clone()), &cover);
        Ok(pay(&env, id, &offer.terms.token, buyer, owed))
    }

    /// Pays the writer what the buyers of a settled offer don't get. Anyone
    /// may call it, and the money goes to the writer.
    pub fn pay_writer(env: Env, id: u64) -> Result<i128, Error> {
        let mut offer = load_offer(&env, id)?;
        let t = offer.terms.clone();
        let owed = match offer.outcome {
            Outcome::Open => return Err(Error::NotSettled),
            Outcome::Changed => t.limit - offer.sold + offer.premiums,
            Outcome::Stood => t.limit + offer.premiums,
            Outcome::Refund => t.limit,
        };
        if offer.writer_paid {
            return Err(Error::NothingToPay);
        }
        offer.writer_paid = true;
        save(&env, &DataKey::Offer(id), &offer);
        Ok(pay(&env, id, &t.token, t.writer, owed))
    }

    // -- reads ---------------------------------------------------------------

    pub fn offer(env: Env, id: u64) -> Result<Offer, Error> {
        load_offer(&env, id)
    }

    pub fn cover(env: Env, id: u64, buyer: Address) -> Cover {
        load_cover(&env, id, &buyer)
    }
}

#[cfg(test)]
mod test;
