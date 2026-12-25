#![no_std]
//! A GDP-linked note: a complete First Print consumer.
//!
//! The issuer deploys it with the money for the largest possible coupon
//! inside. Its terms name a quarter and a settlement policy, so when BEA
//! revises the figure nobody can argue about which estimate sets the coupon.
//! An example, not a product: one coupon, no transfers of the note itself.

/// First Print's interface. In a contract of your own, copy the file next to
/// this one and write `mod first_print;`.
#[path = "../../first_print.rs"]
pub mod first_print;

use first_print::{FirstPrintClient, Policy, Resolution};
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
    /// Its US_REAL_GDP_SAAR series must have one decimal.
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
    /// Must be in the future at issue.
    pub fallback_at: u64,
}

/// What `pay` has fixed and sent.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Payout {
    pub coupon: i128,
    /// What the note still holds for a side whose account couldn't take it.
    pub holder_held: i128,
    pub issuer_held: i128,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Terms,
    Payout,
}

/// The coupon is fixed. The token's own events show what was sent.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Fixed {
    #[topic]
    pub holder: Address,
    pub coupon_bps: i128,
    pub amount: i128,
}

// TTLs as in the oracle: extended to 120 days once below 30 (PLAN C11).
pub const DAY_LEDGERS: u32 = 17_280;
pub const TTL_THRESHOLD: u32 = 30 * DAY_LEDGERS;
pub const TTL_EXTEND_TO: u32 = 120 * DAY_LEDGERS;
const BPS: i128 = 10_000;

// BEGIN readme
/// Base rate plus GDP growth, in basis points, between zero and the cap.
fn coupon(env: &Env, t: &Terms) -> Result<i128, Error> {
    let gdp = Symbol::new(env, "US_REAL_GDP_SAAR");
    match FirstPrintClient::new(env, &t.oracle).resolve(&gdp, &t.period, &t.policy) {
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

/// How many decimals the oracle's growth figures have.
fn gdp_scale(env: &Env, oracle: &Address) -> u32 {
    let gdp = Symbol::new(env, "US_REAL_GDP_SAAR");
    FirstPrintClient::new(env, oracle).series(&gdp).scale
}

fn terms(env: &Env) -> Terms {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
    env.storage().instance().get(&DataKey::Terms).unwrap()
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
            // Else anyone could fix the base coupon before the estimate is out.
            || terms.fallback_at <= env.ledger().timestamp()
            // `coupon` counts one unit as 10 basis points.
            || gdp_scale(&env, &terms.oracle) != 1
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

    /// Pays the holder the coupon and returns the rest to the issuer. Anyone may
    /// call it. Returns the coupon.
    ///
    /// The first call fixes the coupon. A side whose account can't take the
    /// token doesn't hold up the other: its share waits here for another call.
    pub fn pay(env: Env) -> Result<i128, Error> {
        let t = terms(&env);
        let mut payout = match Self::payout(env.clone()) {
            Some(p) if p.holder_held + p.issuer_held == 0 => return Err(Error::AlreadyPaid),
            Some(p) => p,
            None => {
                let coupon_bps = coupon(&env, &t)?;
                let coupon = t.principal * coupon_bps / BPS;
                Fixed {
                    holder: t.holder.clone(),
                    coupon_bps,
                    amount: coupon,
                }
                .publish(&env);
                Payout {
                    coupon,
                    holder_held: coupon,
                    issuer_held: t.principal * t.cap_bps / BPS - coupon,
                }
            }
        };
        send(&env, &t.token, &t.holder, &mut payout.holder_held);
        send(&env, &t.token, &t.issuer, &mut payout.issuer_held);
        env.storage().instance().set(&DataKey::Payout, &payout);
        Ok(payout.coupon)
    }

    // -- reads ---------------------------------------------------------------

    /// The coupon the oracle's answer gives now, in basis points.
    pub fn coupon_bps(env: Env) -> Result<i128, Error> {
        coupon(&env, &terms(&env))
    }

    pub fn terms(env: Env) -> Terms {
        terms(&env)
    }

    /// The coupon and what is still to be sent, once `pay` has run.
    pub fn payout(env: Env) -> Option<Payout> {
        env.storage().instance().get(&DataKey::Payout)
    }
}

#[cfg(test)]
mod test;
