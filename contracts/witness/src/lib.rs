#![no_std]
//! The oracle's answers without having to trust the keys behind them.
//!
//! The oracle takes a figure that enough of its attestors have signed. If one
//! operator holds all their keys, his word is all there is. This contract wants
//! to see more. GitHub runs the public code of this repository, at one fixed
//! commit, on a machine of its own: the code downloads the official document,
//! reads the figure, and has GitHub sign a token that names the commit and the
//! claims it arrived at. `confirm` checks GitHub's signature here, on chain, and
//! keeps the claims. `resolve` passes on an answer of the oracle only if the
//! record behind it is one of them.
//!
//! It has the two functions that other contracts call on the oracle, so a
//! contract that names this address instead of the oracle's needs no other
//! change.
//!
//! The contract has no admin, holds no money and can't be upgraded. Whoever
//! holds the oracle's keys can still leave a figure out or cancel a release, and
//! then there is no answer. They can't bring in another figure.
//!
//! What is left to trust is GitHub, the code at that commit, and the websites
//! that it reads. `config` shows what whoever deployed the contract has chosen.
//! Two things are worth a look before relying on it: the account has to be a
//! personal one (see `MACHINE`), and the keys that the contract began with have
//! to be GitHub's.

use fp_types::{
    canonical_claim, claim_message, live_vintage, PeriodState, Policy, Resolution, SeriesConfig,
    Vintage,
};
use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype,
    symbol_short, Address, Bytes, BytesN, Env, IntoVal, String, Symbol, TryFromVal, Val, Vec,
};
use token::Token;

mod rsa;
mod token;

/// Who signs the tokens.
const ISSUER: &[u8] = b"https://token.actions.githubusercontent.com";
/// A machine of GitHub's. On one of the operator's, any code could run.
///
/// An organisation that pays for larger machines can start them from a disk
/// image of its own, and GitHub says the same about those. A personal account
/// can't. So the answers and the keys here depend on one account, which has to
/// be a personal one. Runs of any other are only listed.
const MACHINE: &[u8] = b"github-hosted";
/// The code says what it arrived at in the token's audience: one of these words,
/// and the hash of the claims or of the keys in hexadecimal.
const CLAIMS: &[u8] = b"first-print:";
const KEYS: &[u8] = b"first-print-keys:";
/// How many other accounts' runs are kept for one claim.
pub const MAX_OTHERS: u32 = 20;

// TTLs as in the oracle: extended to 120 days once below 30 (PLAN C11).
pub const DAY_LEDGERS: u32 = 17_280;
pub const TTL_THRESHOLD: u32 = 30 * DAY_LEDGERS;
pub const TTL_EXTEND_TO: u32 = 120 * DAY_LEDGERS;
const CONFIG: Symbol = symbol_short!("CONFIG");

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// The list is empty, or has a number in it that isn't a 2048-bit RSA key.
    InvalidKeys = 1,
    /// The list has no key at this place.
    UnknownKey = 2,
    /// It isn't made like a job token, or lacks a field that every one has.
    NotAToken = 3,
    /// GitHub didn't sign it, or not with this key.
    BadSignature = 4,
    /// Not from GitHub Actions.
    OtherIssuer = 5,
    /// Another code ran, or another commit of it.
    OtherCode = 6,
    /// It ran on a machine that isn't GitHub's.
    OtherMachine = 7,
    /// The code arrived at something else.
    OtherResult = 8,
    /// Only a run of the account that an answer needs can renew the keys.
    OtherAccount = 9,
    /// The contract has seen this already, or something newer, or its list of
    /// other accounts is full.
    NothingNew = 10,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub oracle: Address,
    /// The code that has to run: a reusable workflow at one commit, as in
    /// `owner/repository/.github/workflows/file.yml@commit`.
    pub workflow: String,
    /// GitHub's number of the account whose run an answer needs. Any other
    /// account can run the same code, and is then listed beside it.
    pub owner: u64,
    /// The keys that the contract began with: the SHA-256 of their moduli, one
    /// after the other. With a key of his own among them, whoever deployed the
    /// contract could have signed anything until the next renewal.
    pub first_keys: BytesN<32>,
    /// GitHub's public keys: the RSA moduli in
    /// https://token.actions.githubusercontent.com/.well-known/jwks
    pub keys: Vec<BytesN<256>>,
    /// The run that read them there, or 0 as long as they are the first ones.
    pub keys_from: u64,
}

/// A run of the code on GitHub.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Run {
    /// The repository that started it. `https://github.com/{repository}/actions/runs/{id}`
    /// shows what it did, unless the repository's owner has deleted it.
    pub repository: String,
    /// GitHub's number of the account that the repository belongs to.
    pub owner: u64,
    pub id: u64,
    /// When this contract was shown its token.
    pub at: u64,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    /// The run of the account that an answer needs, if one arrived at this claim.
    Needed(BytesN<32>),
    /// The runs of other accounts that arrived at it, one for each account. They
    /// have an entry of their own: a long list can't make the one above dearer,
    /// or too large for a transaction.
    Others(BytesN<32>),
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Confirmed {
    pub run: Run,
    /// Those that this account hadn't confirmed yet.
    pub claims: Vec<BytesN<32>>,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct KeysRenewed {
    pub run: Run,
    pub keys: Vec<BytesN<256>>,
}

/// The oracle functions this contract calls: those that every consumer does,
/// and the one that shows the record behind an answer.
#[contractclient(name = "OracleClient")]
pub trait Oracle {
    fn resolve(env: Env, series: Symbol, period: u32, policy: Policy) -> Resolution;
    fn series(env: Env, id: Symbol) -> SeriesConfig;
    fn period(env: Env, series: Symbol, period: u32) -> PeriodState;
}

fn ensure(ok: bool, e: Error) -> Result<(), Error> {
    if ok {
        Ok(())
    } else {
        Err(e)
    }
}

fn config(env: &Env) -> Config {
    let storage = env.storage().instance();
    storage.extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
    storage.get(&CONFIG).unwrap()
}

/// The keys' moduli, one after the other.
fn joined(env: &Env, keys: &Vec<BytesN<256>>) -> Result<Bytes, Error> {
    let ok = !keys.is_empty() && keys.iter().all(|k| rsa::is_key(&k));
    ensure(ok, Error::InvalidKeys)?;
    let mut all = Bytes::new(env);
    for key in keys {
        all.append(&key.into());
    }
    Ok(all)
}

/// The run that this token stands for, if GitHub signed it for the right code on
/// a machine of its own, and the code arrived at `result`.
fn check_token(
    env: &Env,
    cfg: &Config,
    token: &Bytes,
    key: u32,
    kind: &[u8],
    result: &Bytes,
) -> Result<Run, Error> {
    let key = cfg.keys.get(key).ok_or(Error::UnknownKey)?;
    let token = Token::read(token).ok_or(Error::NotAToken)?;
    let signed = rsa::verify(&key, &token.hash, &token.signature);
    ensure(signed, Error::BadSignature)?;

    let field = |name| token.field(name).ok_or(Error::NotAToken);
    let number = |name| token.number(name).ok_or(Error::NotAToken);
    ensure(field("iss")? == ISSUER, Error::OtherIssuer)?;
    let workflow = String::from_bytes(env, field("job_workflow_ref")?);
    ensure(workflow == cfg.workflow, Error::OtherCode)?;
    ensure(field("runner_environment")? == MACHINE, Error::OtherMachine)?;

    let mut audience = Bytes::from_slice(env, kind);
    for byte in env.crypto().sha256(result).to_array() {
        let digit = |n: u8| b"0123456789abcdef"[usize::from(n)];
        audience.extend_from_array(&[digit(byte >> 4), digit(byte & 15)]);
    }
    let said = Bytes::from_slice(env, field("aud")?);
    ensure(said == audience, Error::OtherResult)?;
    Ok(Run {
        repository: String::from_bytes(env, field("repository")?),
        owner: number("repository_owner_id")?,
        id: number("run_id")?,
        at: env.ledger().timestamp(),
    })
}

fn load<T: TryFromVal<Env, Val>>(env: &Env, key: &DataKey) -> Option<T> {
    let storage = env.storage().persistent();
    let value = storage.get(key)?;
    storage.extend_ttl(key, TTL_THRESHOLD, TTL_EXTEND_TO);
    Some(value)
}

fn store<T: IntoVal<Env, Val>>(env: &Env, key: &DataKey, value: &T) {
    let storage = env.storage().persistent();
    storage.set(key, value);
    storage.extend_ttl(key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

/// Keeps the run for this claim, unless its account has one there already or the
/// list of the others is full.
fn keep(env: &Env, cfg: &Config, claim: &BytesN<32>, run: &Run) -> bool {
    if run.owner == cfg.owner {
        let key = DataKey::Needed(claim.clone());
        let new = load::<Run>(env, &key).is_none();
        if new {
            store(env, &key, run);
        }
        return new;
    }
    let key = DataKey::Others(claim.clone());
    let mut runs: Vec<Run> = load(env, &key).unwrap_or(Vec::new(env));
    let new = runs.len() < MAX_OTHERS && runs.iter().all(|r| r.owner != run.owner);
    if new {
        runs.push_back(run.clone());
        store(env, &key, &runs);
    }
    new
}

/// What the attestors signed for this record of the oracle's.
fn claim_of(env: &Env, cfg: &Config, series: &Symbol, period: u32, v: &Vintage) -> BytesN<32> {
    let network = env.ledger().network_id();
    let (oracle, attempt) = (&cfg.oracle, v.attempt);
    let claim = canonical_claim(env, &network, oracle, series, period, attempt, &v.input);
    claim_message(env, &claim)
}

#[contract]
pub struct Witness;

#[contractimpl]
impl Witness {
    pub fn __constructor(
        env: Env,
        oracle: Address,
        workflow: String,
        owner: u64,
        keys: Vec<BytesN<256>>,
    ) -> Result<(), Error> {
        let first_keys = env.crypto().sha256(&joined(&env, &keys)?).to_bytes();
        let cfg = Config {
            oracle,
            workflow,
            owner,
            first_keys,
            keys,
            keys_from: 0,
        };
        env.storage().instance().set(&CONFIG, &cfg);
        Ok(())
    }

    /// Shows the contract a job token, which anyone may do. `key` is the place
    /// in the list of the key that signed it, and `claims` are what the run
    /// arrived at, in the order that its audience is the hash of.
    ///
    /// A token opens doors elsewhere for a few minutes only. Here its age
    /// doesn't matter, as long as the key is still in the list: what GitHub said
    /// about a run stays true.
    pub fn confirm(
        env: Env,
        token: Bytes,
        key: u32,
        claims: Vec<BytesN<32>>,
    ) -> Result<Run, Error> {
        let cfg = config(&env);
        let mut all = Bytes::new(&env);
        for claim in &claims {
            all.append(&claim.into());
        }
        let run = check_token(&env, &cfg, &token, key, CLAIMS, &all)?;
        let mut news = Vec::new(&env);
        for claim in claims {
            if keep(&env, &cfg, &claim, &run) {
                news.push_back(claim);
            }
        }
        ensure(!news.is_empty(), Error::NothingNew)?;
        let done = run.clone();
        Confirmed { run, claims: news }.publish(&env);
        Ok(done)
    }

    /// GitHub changes its keys from time to time, and publishes the next one
    /// before it signs with it. The same code reads the list, and has a token
    /// signed for it with a key that this contract knows already.
    pub fn renew(env: Env, token: Bytes, key: u32, keys: Vec<BytesN<256>>) -> Result<Run, Error> {
        let mut cfg = config(&env);
        let run = check_token(&env, &cfg, &token, key, KEYS, &joined(&env, &keys)?)?;
        ensure(run.owner == cfg.owner, Error::OtherAccount)?;
        // GitHub counts its runs up. An old token must not bring back a key that
        // it has withdrawn.
        ensure(run.id > cfg.keys_from, Error::NothingNew)?;
        cfg.keys = keys.clone();
        cfg.keys_from = run.id;
        env.storage().instance().set(&CONFIG, &cfg);
        let done = run.clone();
        KeysRenewed { run, keys }.publish(&env);
        Ok(done)
    }

    /// The oracle's answer if GitHub's signature is behind it, and `Pending` as
    /// long as it isn't.
    ///
    /// - `Label(l)` is that version.
    /// - `FirstPrint` is the first version that the series has. If the oracle's
    ///   admin has cancelled that release, the oracle goes on to the next one.
    ///   Here the answer is `Unavailable`, or the admin could choose.
    /// - `AsOf(t)` has no answer here, `Unavailable`: it is the latest version
    ///   on record, and no signature shows that a later one was left out.
    pub fn resolve(env: Env, series: Symbol, period: u32, policy: Policy) -> Resolution {
        let cfg = config(&env);
        let oracle = OracleClient::new(&env, &cfg.oracle);
        let label = match policy {
            Policy::Label(label) => label,
            Policy::FirstPrint => oracle.series(&series).labels.get_unchecked(0),
            Policy::AsOf(_) => return Resolution::Unavailable,
        };
        let answer = oracle.resolve(&series, &period, &Policy::Label(label.clone()));
        if !matches!(answer, Resolution::Ready(..)) {
            return answer;
        }
        // The answer is taken from the record, because that is what the claim
        // was made of.
        if let Some((_, v)) = live_vintage(&oracle.period(&series, &period), &label) {
            let claim = claim_of(&env, &cfg, &series, period, &v);
            if load::<Run>(&env, &DataKey::Needed(claim)).is_some() {
                return Resolution::Ready(v.input.value, v.input.label, v.input.released_at);
            }
        }
        Resolution::Pending
    }

    /// As on the oracle.
    pub fn series(env: Env, id: Symbol) -> SeriesConfig {
        OracleClient::new(&env, &config(&env).oracle).series(&id)
    }

    /// The runs on GitHub that arrived at this version as the oracle has it: the
    /// one that an answer needs first, then those of other accounts.
    pub fn runs(env: Env, series: Symbol, period: u32, label: Symbol) -> Vec<Run> {
        let cfg = config(&env);
        let state = OracleClient::new(&env, &cfg.oracle).period(&series, &period);
        let mut runs = Vec::new(&env);
        if let Some((_, v)) = live_vintage(&state, &label) {
            let claim = claim_of(&env, &cfg, &series, period, &v);
            runs.extend(load::<Run>(&env, &DataKey::Needed(claim.clone())));
            runs.extend(
                load::<Vec<Run>>(&env, &DataKey::Others(claim))
                    .into_iter()
                    .flatten(),
            );
        }
        runs
    }

    pub fn config(env: Env) -> Config {
        config(&env)
    }
}

#[cfg(test)]
mod test;
