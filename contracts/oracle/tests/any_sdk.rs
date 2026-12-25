//! Other contracts read the oracle through `examples/first_print.rs`, the one
//! file that their authors copy. Here a small contract does, built in this
//! workspace. `pnpm check:sdk` builds the same contract with other versions of
//! the SDK, and lets each of these builds ask the same questions.

use fp_oracle::{Oracle, OracleClient};
use fp_testkit::{gov, network_id, pubkeys, test_key, Claim, SigningKey, TESTNET};
use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    vec, Address, Env, Symbol,
};

#[path = "any_sdk/ask.rs"]
mod ask;
#[path = "../../../examples/first_print.rs"]
mod first_print;

use ask::{Ask, AskClient};
use first_print::{Policy, Resolution};

const NOW: u64 = 1_797_000_000;
const WINDOW: u64 = 60;
const Q3: u32 = 20263;
const Q4: u32 = 20264;

struct World {
    env: Env,
    oracle: Address,
    gdp: Symbol,
}

/// Two final estimates for the third quarter, and a cancelled one for the
/// fourth.
fn world() -> World {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_network_id(network_id(TESTNET));
    env.ledger().set_timestamp(NOW);
    let admin = Address::generate(&env);
    let keys: Vec<SigningKey> = (0..3).map(test_key).collect();
    let token = env
        .register_stellar_asset_contract_v2(admin.clone())
        .address();
    let registered = pubkeys(&env, &keys);
    let id = env.register(
        Oracle,
        (admin, registered, 2u32, WINDOW, token, 0i128, 0u64),
    );
    let oracle = OracleClient::new(&env, &id);

    let name = |s: &str| Symbol::new(&env, s);
    let gdp = name("US_REAL_GDP_SAAR");
    let labels = vec![&env, name("ADV"), name("SECOND"), name("THIRD")];
    oracle.register_series(&gdp, &name("pct"), &1, &labels);
    for (label, value, released_at, doc) in [
        ("ADV", 34, NOW - 90_000, 1),
        ("SECOND", 43, NOW - 60_000, 2),
    ] {
        let v = gov(&env, label, value, released_at, doc);
        let claim = Claim {
            oracle: &id,
            series: &gdp,
            period: Q3,
            attempt: 0,
            input: &v,
        };
        oracle.propose(&gdp, &Q3, &v, &claim.sign(&env, &keys, &[0, 2]));
    }
    oracle.skip_label(&gdp, &Q4, &name("ADV"));
    env.ledger().set_timestamp(NOW + WINDOW);
    World {
        env,
        oracle: id,
        gdp,
    }
}

/// Asks through the contract at `ask` for every kind of policy and answer.
fn assert_reads_the_oracle(w: &World, ask: &Address, build: &str) {
    let name = |s: &str| Symbol::new(&w.env, s);
    let client = AskClient::new(&w.env, ask);
    let adv = Resolution::Ready(34, name("ADV"), NOW - 90_000);
    let second = Resolution::Ready(43, name("SECOND"), NOW - 60_000);
    let questions = [
        (Q3, Policy::FirstPrint, adv.clone()),
        (Q3, Policy::Label(name("SECOND")), second.clone()),
        (Q3, Policy::Label(name("THIRD")), Resolution::Pending),
        (Q3, Policy::AsOf(NOW - 60_001), adv),
        (Q3, Policy::AsOf(NOW - 60_000), second),
        (Q4, Policy::Label(name("ADV")), Resolution::Unavailable),
    ];
    for (period, policy, answer) in questions {
        let got = client.ask(&w.oracle, &w.gdp, &period, &policy);
        assert_eq!(got, answer, "{build}: {policy:?} for {period}");
    }
    assert_eq!(client.decimals(&w.oracle, &w.gdp), 1, "{build}: decimals");
}

#[test]
fn a_contract_reads_the_oracle_with_the_copied_file() {
    let w = world();
    let ask = w.env.register(Ask, ());
    assert_reads_the_oracle(&w, &ask, "this workspace");
}

/// `FP_ASK_WASM` lists the builds.
#[test]
#[ignore = "`pnpm check:sdk` builds the contracts that it reads"]
fn a_contract_built_with_another_sdk_reads_the_oracle_too() {
    let builds = std::env::var("FP_ASK_WASM").expect("run `pnpm check:sdk`");
    for path in builds.split(':') {
        let wasm = std::fs::read(path).unwrap_or_else(|e| panic!("{path}: {e}"));
        let w = world();
        let ask = w.env.register(wasm.as_slice(), ());
        assert_reads_the_oracle(&w, &ask, path);
        println!("asked by {path}");
    }
}
