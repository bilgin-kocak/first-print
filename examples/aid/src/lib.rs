#![no_std]
//! Aid in parts: a First Print consumer that pays people on more than one
//! official figure.
//!
//! When a hurricane hits, its official strength is out the same evening. The
//! final report comes months later and can say something else. A fund that
//! waits for it is right but late, and one that pays on the first figure is in
//! time but can be wrong. Here the money has parts, and each names the versions
//! that count for it and the line that one of them has to reach. That covers
//! the rules that real programs use:
//!
//! - half at 932 mb in the evening's bulletin, the rest at 920 mb in the final
//!   report: two parts with a version each;
//! - paid on the bulletin, or later if only the final report reaches the line:
//!   one part with both versions. The US insures its farmers against hurricanes
//!   this way: later storm data can add a county and never removes one.
//!
//! The fund pays everything in before the storm. A part that is due goes to
//! everyone on the list at once, and the fund gets back what can't become due
//! any more. Nobody ever has to return what they were paid. A feed that holds
//! only the latest value can't do this: the first figure is gone once the final
//! one is out.
//!
//! An example, not a product: whom to help stays the fund's decision, and one
//! list holds as many people as one transaction can pay.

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
    AidUnknown = 2,
    /// No figure that decides anything is final yet.
    NotFinalYet = 3,
    /// Every part has gone to the people or back to the fund.
    NothingLeft = 4,
    /// The contract keeps no money for this account.
    NothingKept = 5,
}

/// When a figure reaches a line. Figures are whole numbers in the series'
/// scale, so these two are enough: "above 40" is "at least 41".
#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum Cmp {
    /// For heat, wind or rain.
    Gte,
    /// For cold, or for a storm's pressure: the lower, the stronger.
    Lte,
}

/// One part of the money, and what decides it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Part {
    /// The versions that count, such as FirstPrint or Label("REPORT"). The
    /// first one that reaches the line pays the part, and no later one takes it
    /// back.
    pub on: Vec<Policy>,
    /// The line that one of them has to reach.
    pub threshold: i128,
    /// What each person gets.
    pub amount: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Terms {
    pub oracle: Address,
    pub series: Symbol,
    pub period: u32,
    pub cmp: Cmp,
    /// How many decimals the thresholds have. Must be the series' own scale.
    pub scale: u32,
    pub parts: Vec<Part>,
    pub people: Vec<Address>,
    /// Pays everything in at the start, and gets back what isn't due.
    pub fund: Address,
    pub token: Address,
    /// A figure that isn't final by then doesn't count any more.
    pub fallback_at: u64,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum Outcome {
    /// None of its figures has reached the line, and one can still come.
    Waiting,
    /// The part went to everyone on the list.
    Paid,
    /// The part went back to the fund.
    Returned,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Aid {
    pub terms: Terms,
    /// What became of each part, in the order of the terms.
    pub outcomes: Vec<Outcome>,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Count,
    Aid(u64),
    /// Money that this account couldn't take when it was sent.
    Kept(u64, Address),
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Opened {
    #[topic]
    pub id: u64,
    pub fund: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Decided {
    #[topic]
    pub id: u64,
    #[topic]
    pub part: u32,
    pub outcome: Outcome,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Kept {
    #[topic]
    pub id: u64,
    pub to: Address,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Collected {
    #[topic]
    pub id: u64,
    pub to: Address,
    pub amount: i128,
}

// TTLs as in the oracle: extended to 120 days once below 30 (PLAN C11).
pub const DAY_LEDGERS: u32 = 17_280;
pub const TTL_THRESHOLD: u32 = 30 * DAY_LEDGERS;
pub const TTL_EXTEND_TO: u32 = 120 * DAY_LEDGERS;
/// One transaction asks for every version and pays everyone on the list, and the
/// network limits its size.
pub const MAX_PEOPLE: u32 = 40;
pub const MAX_PARTS: u32 = 4;
pub const MAX_VERSIONS: u32 = 4;

// BEGIN readme
/// What the official figures say about a part by now. One version that reaches
/// the line is enough. The part goes back once none of them can any more.
fn decide(env: &Env, t: &Terms, part: &Part) -> Outcome {
    let oracle = FirstPrintClient::new(env, &t.oracle);
    let in_time = env.ledger().timestamp() < t.fallback_at;
    let mut outcome = Outcome::Returned;
    for on in part.on.iter() {
        match oracle.resolve(&t.series, &t.period, &on) {
            Resolution::Ready(value, ..) if reaches(t.cmp, value, part.threshold) => {
                return Outcome::Paid
            }
            Resolution::Pending if in_time => outcome = Outcome::Waiting,
            _ => {}
        }
    }
    outcome
}

/// Whether a figure reaches a part's line.
fn reaches(cmp: Cmp, value: i128, threshold: i128) -> bool {
    match cmp {
        Cmp::Gte => value >= threshold,
        Cmp::Lte => value <= threshold,
    }
}
// END readme

fn load(env: &Env, id: u64) -> Result<Aid, Error> {
    let aid = env.storage().persistent().get(&DataKey::Aid(id));
    aid.ok_or(Error::AidUnknown)
}

fn load_kept(env: &Env, id: u64, to: &Address) -> i128 {
    let key = DataKey::Kept(id, to.clone());
    env.storage().persistent().get(&key).unwrap_or(0)
}

fn save<T: IntoVal<Env, Val>>(env: &Env, key: &DataKey, value: &T) {
    let storage = env.storage();
    storage.persistent().set(key, value);
    storage
        .persistent()
        .extend_ttl(key, TTL_THRESHOLD, TTL_EXTEND_TO);
    storage.instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

/// Sends money, or keeps it for `collect` if the account can't take it now: a
/// frozen account or one without a trustline must not hold up the others.
fn send(env: &Env, id: u64, token: &Address, to: Address, amount: i128) {
    let here = env.current_contract_address();
    let sent = token::Client::new(env, token).try_transfer(&here, &to, &amount);
    if !matches!(sent, Ok(Ok(()))) {
        let kept = load_kept(env, id, &to) + amount;
        save(env, &DataKey::Kept(id, to.clone()), &kept);
        Kept { id, to, amount }.publish(env);
    }
}

#[contract]
pub struct AidContract;

#[contractimpl]
impl AidContract {
    /// Opens aid and returns its id. The fund signs and pays every part in.
    pub fn open(env: Env, terms: Terms) -> Result<u64, Error> {
        let Terms { people, parts, .. } = &terms;
        let twice = |p| people.first_index_of(&p) != people.last_index_of(&p);
        let within = |len, max| (1..=max).contains(&len);
        let oracle = FirstPrintClient::new(&env, &terms.oracle);
        if !within(people.len(), MAX_PEOPLE)
            || people.iter().any(twice)
            || !within(parts.len(), MAX_PARTS)
            || parts
                .iter()
                .any(|p| p.amount <= 0 || !within(p.on.len(), MAX_VERSIONS))
            || terms.fallback_at <= env.ledger().timestamp()
            || oracle.series(&terms.series).scale != terms.scale
        {
            return Err(Error::InvalidTerms);
        }
        terms.fund.require_auth();
        let mut each = 0;
        for part in parts.iter() {
            // Asks once now, so a version the oracle can't answer for (an
            // unknown label) fails here and not when the money is due.
            for on in part.on.iter() {
                oracle.resolve(&terms.series, &terms.period, &on);
            }
            each += part.amount;
        }
        token::Client::new(&env, &terms.token).transfer(
            &terms.fund,
            env.current_contract_address(),
            &(each * i128::from(people.len())),
        );
        let id: u64 = env.storage().instance().get(&DataKey::Count).unwrap_or(0);
        env.storage().instance().set(&DataKey::Count, &(id + 1));
        let fund = terms.fund.clone();
        Opened { id, fund }.publish(&env);
        let outcomes = Vec::from_iter(&env, parts.iter().map(|_| Outcome::Waiting));
        save(&env, &DataKey::Aid(id), &Aid { terms, outcomes });
        Ok(id)
    }

    /// Pays what the oracle's final figures decide by now, and says what became
    /// of each part. Anyone may call it, again and again.
    pub fn pay(env: Env, id: u64) -> Result<Vec<Outcome>, Error> {
        let mut aid = load(&env, id)?;
        let t = aid.terms.clone();
        if !aid.outcomes.contains(Outcome::Waiting) {
            return Err(Error::NothingLeft);
        }
        // What each person gets now, and what goes back for each of them.
        let (mut each, mut back) = (0, 0);
        for (i, part) in (0..).zip(t.parts.iter()) {
            if aid.outcomes.get(i) != Some(Outcome::Waiting) {
                continue;
            }
            let outcome = decide(&env, &t, &part);
            match outcome {
                Outcome::Waiting => continue,
                Outcome::Paid => each += part.amount,
                Outcome::Returned => back += part.amount,
            }
            aid.outcomes.set(i, outcome);
            Decided {
                id,
                part: i,
                outcome,
            }
            .publish(&env);
        }
        if each + back == 0 {
            return Err(Error::NotFinalYet);
        }
        save(&env, &DataKey::Aid(id), &aid);
        if each > 0 {
            for person in t.people.iter() {
                send(&env, id, &t.token, person, each);
            }
        }
        if back > 0 {
            let whole = back * i128::from(t.people.len());
            send(&env, id, &t.token, t.fund, whole);
        }
        Ok(aid.outcomes)
    }

    /// Sends an account the money it couldn't take before. Anyone may call it.
    pub fn collect(env: Env, id: u64, to: Address) -> Result<i128, Error> {
        let token = load(&env, id)?.terms.token;
        let amount = load_kept(&env, id, &to);
        if amount == 0 {
            return Err(Error::NothingKept);
        }
        let key = DataKey::Kept(id, to.clone());
        env.storage().persistent().remove(&key);
        let here = env.current_contract_address();
        token::Client::new(&env, &token).transfer(&here, &to, &amount);
        Collected { id, to, amount }.publish(&env);
        Ok(amount)
    }

    // -- reads ---------------------------------------------------------------

    pub fn aid(env: Env, id: u64) -> Result<Aid, Error> {
        load(&env, id)
    }

    /// What the contract keeps for an account that couldn't take it.
    pub fn kept(env: Env, id: u64, to: Address) -> i128 {
        load_kept(&env, id, &to)
    }
}

#[cfg(test)]
mod test;
