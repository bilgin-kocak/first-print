//! About the smallest contract that reads First Print. `pnpm check:sdk` builds
//! it with every major version of the SDK since 22.

use crate::first_print::{FirstPrintClient, Policy, Resolution};
use soroban_sdk::{contract, contractimpl, Address, Env, Symbol};

#[contract]
pub struct Ask;

#[contractimpl]
impl Ask {
    pub fn ask(
        env: Env,
        oracle: Address,
        series: Symbol,
        period: u32,
        policy: Policy,
    ) -> Resolution {
        FirstPrintClient::new(&env, &oracle).resolve(&series, &period, &policy)
    }

    pub fn decimals(env: Env, oracle: Address, series: Symbol) -> u32 {
        FirstPrintClient::new(&env, &oracle).series(&series).scale
    }
}
