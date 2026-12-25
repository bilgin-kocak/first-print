//! First Print's interface. Copy this file into your contract's `src/`. It
//! needs nothing but `soroban-sdk`, and works with every major version of it
//! since 22 (`pnpm check:sdk`).

use soroban_sdk::{contractclient, contracttype, Env, Symbol, Vec};

/// Which version of a figure your contract settles on.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Policy {
    /// The first estimate that wasn't cancelled.
    FirstPrint,
    /// The estimate with this name, such as `SECOND`.
    Label(Symbol),
    /// The latest estimate that was out at this Unix time.
    AsOf(u64),
}

/// The oracle's answer.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Resolution {
    /// The value, the estimate's name and its release time.
    Ready(i128, Symbol, u64),
    /// Not final yet, so ask again later.
    Pending,
    /// The release was cancelled, so there will never be an answer.
    Unavailable,
}

/// What a series is, and how to read its values.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SeriesConfig {
    pub unit: Symbol,
    /// How many decimals a value has: with 1, `34` is 3.4.
    pub scale: u32,
    /// The names of the estimates, in the order they come out.
    pub labels: Vec<Symbol>,
}

/// `FirstPrintClient::new(&env, &oracle).resolve(&series, &period, &policy)`
#[allow(dead_code)] // The macro makes the client from this trait, and nothing else uses it.
#[contractclient(name = "FirstPrintClient")]
pub trait FirstPrint {
    fn resolve(env: Env, series: Symbol, period: u32, policy: Policy) -> Resolution;
    fn series(env: Env, id: Symbol) -> SeriesConfig;
}
