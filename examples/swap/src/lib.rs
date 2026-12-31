#![no_std]
//! Swaps on a revision: a First Print consumer that asks for two versions.
//!
//! Two parties take opposite sides on how far a quarter's figure moves between
//! two answers, for example from the first print to the second estimate. Each
//! pays in the most it can lose when they open the swap, so neither has to
//! trust the other to pay. An example, not a product: one quarter, one
//! payment, and a side can't be sold on.

/// First Print's interface. In a contract of your own, copy the file next to
/// this one and write `mod first_print;`.
#[path = "../../first_print.rs"]
pub mod first_print;

use first_print::{FirstPrintClient, Policy, Resolution};
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, Env, Symbol,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    InvalidTerms = 1,
    SwapUnknown = 2,
    NotFinalYet = 3,
    AlreadySettled = 4,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Terms {
    /// Its US_REAL_GDP_SAAR series must have one decimal.
    pub oracle: Address,
    /// YYYYQ: 20263 is Q3 2026.
    pub period: u32,
    /// The answer the revision is measured from, such as FirstPrint.
    pub from: Policy,
    /// The answer it is measured to, such as Label("SECOND").
    pub to: Policy,
    /// Receives the difference when the figure was revised up, pays it when down.
    pub long: Address,
    pub short: Address,
    pub notional: i128,
    /// The most either side can lose, in basis points of the notional. Both
    /// pay it in at the start.
    pub cap_bps: i128,
    pub token: Address,
    /// If an answer is still missing at this time, each side gets its money back.
    /// Must be in the future when the swap opens.
    pub fallback_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Swap {
    pub terms: Terms,
    /// What the long side gained, negative for a loss, once `settle` has run.
    pub paid: Option<i128>,
    /// What the contract holds for each side: first what it paid in, and after
    /// `settle` whatever its account couldn't take.
    pub long_held: i128,
    pub short_held: i128,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Count,
    Swap(u64),
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Opened {
    #[topic]
    pub id: u64,
    pub long: Address,
    pub short: Address,
    /// What each side paid in.
    pub stake: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Settled {
    #[topic]
    pub id: u64,
    pub revision_bps: i128,
    /// What the long side gained; negative when the short side did.
    pub amount: i128,
}

// Each write extends an entry to 120 days once below 30. A read does not (PLAN C11).
pub const DAY_LEDGERS: u32 = 17_280;
pub const TTL_THRESHOLD: u32 = 30 * DAY_LEDGERS;
pub const TTL_EXTEND_TO: u32 = 120 * DAY_LEDGERS;
const BPS: i128 = 10_000;

// BEGIN readme
/// How far GDP growth moved between the two answers, in basis points, up to the cap.
fn revision(env: &Env, t: &Terms) -> Result<i128, Error> {
    let gdp = Symbol::new(env, "US_REAL_GDP_SAAR");
    let oracle = FirstPrintClient::new(env, &t.oracle);
    let ask = |policy: &Policy| oracle.resolve(&gdp, &t.period, policy);
    match (ask(&t.from), ask(&t.to)) {
        // 43 is 4.3%, so one unit is 10 basis points.
        (Resolution::Ready(from, ..), Resolution::Ready(to, ..)) => {
            Ok(((to - from) * 10).clamp(-t.cap_bps, t.cap_bps))
        }
        // An estimate was cancelled, so there is no revision to pay for.
        (Resolution::Unavailable, _) | (_, Resolution::Unavailable) => Ok(0),
        _ if env.ledger().timestamp() >= t.fallback_at => Ok(0),
        _ => Err(Error::NotFinalYet),
    }
}
// END readme

/// How many decimals the oracle's growth figures have.
fn gdp_scale(env: &Env, oracle: &Address) -> u32 {
    let gdp = Symbol::new(env, "US_REAL_GDP_SAAR");
    FirstPrintClient::new(env, oracle).series(&gdp).scale
}

/// What each side pays in at the start.
fn stake(t: &Terms) -> i128 {
    t.notional * t.cap_bps / BPS
}

fn load(env: &Env, id: u64) -> Result<Swap, Error> {
    let swap = env.storage().persistent().get(&DataKey::Swap(id));
    swap.ok_or(Error::SwapUnknown)
}

fn save(env: &Env, id: u64, swap: &Swap) {
    let (key, storage) = (DataKey::Swap(id), env.storage());
    storage.persistent().set(&key, swap);
    storage
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
    storage.instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

/// Sends `to` what is held for it. When the token refuses, it stays held.
fn send(env: &Env, token: &Address, to: &Address, held: &mut i128) {
    let (token, here) = (
        token::Client::new(env, token),
        env.current_contract_address(),
    );
    if *held > 0 && token.try_transfer(&here, to, held) == Ok(Ok(())) {
        *held = 0;
    }
}

#[contract]
pub struct SwapContract;

#[contractimpl]
impl SwapContract {
    /// Opens a swap and returns its id. Both sides sign the terms, and each
    /// pays in the most it can lose.
    pub fn open(env: Env, terms: Terms) -> Result<u64, Error> {
        if terms.notional <= 0
            || !(1..=BPS).contains(&terms.cap_bps)
            || terms.from == terms.to
            || terms.long == terms.short
            // Else either side could take its money back before the answers are out.
            || terms.fallback_at <= env.ledger().timestamp()
            // `revision` counts one unit as 10 basis points.
            || gdp_scale(&env, &terms.oracle) != 1
        {
            return Err(Error::InvalidTerms);
        }
        terms.long.require_auth();
        terms.short.require_auth();
        // Asks once now, so a policy the oracle can't answer (an unknown
        // label) fails here and not when the money is due.
        let _ = revision(&env, &terms);
        let (token, stake) = (token::Client::new(&env, &terms.token), stake(&terms));
        for side in [&terms.long, &terms.short] {
            token.transfer(side, env.current_contract_address(), &stake);
        }
        let id: u64 = env.storage().instance().get(&DataKey::Count).unwrap_or(0);
        env.storage().instance().set(&DataKey::Count, &(id + 1));
        let (long, short) = (terms.long.clone(), terms.short.clone());
        let swap = Swap {
            terms,
            paid: None,
            long_held: stake,
            short_held: stake,
        };
        save(&env, id, &swap);
        Opened {
            id,
            long,
            short,
            stake,
        }
        .publish(&env);
        Ok(id)
    }

    /// Pays the difference and returns the rest of both stakes. Anyone may call
    /// it. Returns what the long side gained, negative for a loss.
    ///
    /// The first call fixes the amount. A side whose account can't take the
    /// token doesn't hold up the other: its share waits here for another call.
    pub fn settle(env: Env, id: u64) -> Result<i128, Error> {
        let mut swap = load(&env, id)?;
        let t = swap.terms.clone();
        let amount = match swap.paid {
            Some(_) if swap.long_held + swap.short_held == 0 => return Err(Error::AlreadySettled),
            Some(amount) => amount,
            None => {
                let revision_bps = revision(&env, &t)?;
                let amount = t.notional * revision_bps / BPS;
                swap.paid = Some(amount);
                swap.long_held += amount;
                swap.short_held -= amount;
                Settled {
                    id,
                    revision_bps,
                    amount,
                }
                .publish(&env);
                amount
            }
        };
        send(&env, &t.token, &t.long, &mut swap.long_held);
        send(&env, &t.token, &t.short, &mut swap.short_held);
        save(&env, id, &swap);
        Ok(amount)
    }

    // -- reads ---------------------------------------------------------------

    /// The revision the oracle's answers give now, in basis points.
    pub fn revision_bps(env: Env, id: u64) -> Result<i128, Error> {
        revision(&env, &load(&env, id)?.terms)
    }

    pub fn swap(env: Env, id: u64) -> Result<Swap, Error> {
        load(&env, id)
    }
}

#[cfg(test)]
mod test;
