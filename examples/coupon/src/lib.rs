//! A GDP-linked coupon: the smallest useful First Print consumer.
//!
//! The note's terms name a quarter and a settlement policy when it is issued.
//! After that nobody can argue about which estimate sets the coupon. The
//! README quotes the marked part of this file.
#![no_std]

// BEGIN readme
use fp_types::{OracleClient, Policy, Resolution};
use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, Address, Env, Symbol,
};

#[contracttype]
#[derive(Clone)]
pub struct Terms {
    pub oracle: Address,
    pub period: u32,    // 20263 = Q3 2026
    pub policy: Policy, // FirstPrint, Label("SECOND") or AsOf(t): fixed at issue
    pub base_bps: i128, // coupon at 0% growth
}

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Error {
    NotFinalYet = 1,
    ReleaseCancelled = 2,
}

#[contract]
pub struct Coupon;

#[contractimpl]
impl Coupon {
    pub fn __constructor(env: Env, terms: Terms) {
        env.storage()
            .instance()
            .set(&symbol_short!("terms"), &terms);
    }

    /// Base rate plus GDP growth, never below zero, in basis points.
    pub fn coupon_bps(env: Env) -> Result<i128, Error> {
        let t: Terms = env
            .storage()
            .instance()
            .get(&symbol_short!("terms"))
            .unwrap();
        let gdp = Symbol::new(&env, "US_REAL_GDP_SAAR");
        match OracleClient::new(&env, &t.oracle).resolve(&gdp, &t.period, &t.policy) {
            // 43 is 4.3%, so one unit is 10 basis points.
            Resolution::Ready(growth, _label, _released_at) => {
                Ok((t.base_bps + growth * 10).max(0))
            }
            Resolution::Pending => Err(Error::NotFinalYet),
            Resolution::Unavailable => Err(Error::ReleaseCancelled),
        }
    }
}
// END readme

#[cfg(test)]
mod test;
