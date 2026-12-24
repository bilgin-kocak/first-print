#![no_std]
//! A GDP-linked note: a complete First Print consumer.
//!
//! The issuer deploys it with the money for the largest possible coupon
//! inside. Its terms name a quarter and a settlement policy, so when BEA
//! revises the figure nobody can argue about which estimate sets the coupon.
//! An example, not a product: one coupon, no transfers of the note itself.

use fp_types::{OracleClient, Policy, Resolution};
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, token,
    Address, Env, Symbol,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    InvalidTerms = 1,
    NotFinalYet = 2,
    AlreadyPaid = 3,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Terms {
    pub oracle: Address,
    /// YYYYQ: 20263 is Q3 2026.
    pub period: u32,
    /// FirstPrint, Label("SECOND") or AsOf(t): fixed at issue.
    pub policy: Policy,
    /// The coupon at 0% growth, in basis points of the principal.
    pub base_bps: i128,
    /// The largest coupon. The issuer pays it in at issue.
    pub cap_bps: i128,
    pub principal: i128,
    pub token: Address,
    pub issuer: Address,
    pub holder: Address,
    /// If the estimate is still missing at this time, the coupon is `base_bps`.
    pub fallback_at: u64,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Terms,
    Paid,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Paid {
    #[topic]
    pub holder: Address,
    pub coupon_bps: i128,
    pub amount: i128,
}

pub const DAY_LEDGERS: u32 = 17_280;
pub const TTL_THRESHOLD: u32 = 30 * DAY_LEDGERS;
pub const TTL_EXTEND_TO: u32 = 120 * DAY_LEDGERS;
const BPS: i128 = 10_000;

// BEGIN readme
/// Base rate plus GDP growth, in basis points, between zero and the cap.
fn coupon(env: &Env, t: &Terms) -> Result<i128, Error> {
    let gdp = Symbol::new(env, "US_REAL_GDP_SAAR");
    match OracleClient::new(env, &t.oracle).resolve(&gdp, &t.period, &t.policy) {
        // 43 is 4.3%, so one unit is 10 basis points.
        Resolution::Ready(growth, _label, _released_at) => {
            Ok((t.base_bps + growth * 10).clamp(0, t.cap_bps))
        }
        // The release was cancelled, or it is still missing after `fallback_at`.
        Resolution::Unavailable => Ok(t.base_bps),
        Resolution::Pending if env.ledger().timestamp() >= t.fallback_at => Ok(t.base_bps),
        Resolution::Pending => Err(Error::NotFinalYet),
    }
}
// END readme

fn terms(env: &Env) -> Terms {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
    env.storage().instance().get(&DataKey::Terms).unwrap()
}

#[contract]
pub struct NoteContract;

#[contractimpl]
impl NoteContract {
    /// Issues the note and takes the largest coupon from the issuer.
    pub fn __constructor(env: Env, terms: Terms) {
        terms.issuer.require_auth();
        if terms.principal <= 0
            || terms.base_bps < 0
            || terms.cap_bps < terms.base_bps
            || terms.cap_bps > BPS
        {
            panic_with_error!(&env, Error::InvalidTerms);
        }
        // Asks once now, so a policy the oracle can't answer (an unknown
        // label) fails here and not when the coupon is due.
        let _ = coupon(&env, &terms);
        token::Client::new(&env, &terms.token).transfer(
            &terms.issuer,
            env.current_contract_address(),
            &(terms.principal * terms.cap_bps / BPS),
        );
        env.storage().instance().set(&DataKey::Terms, &terms);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
    }

    /// Pays the holder the coupon and returns the rest to the issuer, once.
    /// Anyone may call it.
    pub fn pay(env: Env) -> Result<i128, Error> {
        let t = terms(&env);
        if env.storage().instance().has(&DataKey::Paid) {
            return Err(Error::AlreadyPaid);
        }
        let coupon_bps = coupon(&env, &t)?;
        let amount = t.principal * coupon_bps / BPS;
        env.storage().instance().set(&DataKey::Paid, &amount);
        let token = token::Client::new(&env, &t.token);
        let note = env.current_contract_address();
        token.transfer(&note, &t.holder, &amount);
        token.transfer(&note, &t.issuer, &(t.principal * t.cap_bps / BPS - amount));
        Paid {
            holder: t.holder,
            coupon_bps,
            amount,
        }
        .publish(&env);
        Ok(amount)
    }

    // -- reads ---------------------------------------------------------------

    /// The coupon the oracle's answer gives now, in basis points.
    pub fn coupon_bps(env: Env) -> Result<i128, Error> {
        coupon(&env, &terms(&env))
    }

    pub fn terms(env: Env) -> Terms {
        terms(&env)
    }

    /// What `pay` sent the holder, once it has run.
    pub fn paid(env: Env) -> Option<i128> {
        env.storage().instance().get(&DataKey::Paid)
    }
}

#[cfg(test)]
mod test;
