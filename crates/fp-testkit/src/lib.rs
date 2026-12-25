//! What the contracts' tests and the fuzz target share: test keys, claims
//! signed with them, and a model of the oracle's rules. It is only ever a
//! dev-dependency, so none of it gets into a contract's wasm.

pub mod model;

use ed25519_dalek::Signer;
use fp_types::{canonical_claim, claim_message, Anchor, AttestorSig, Tier, VintageInput};
use sha2::{Digest, Sha256};
use soroban_sdk::{Address, BytesN, Env, Symbol, Vec};

pub use ed25519_dalek::SigningKey;

pub const TESTNET: &str = "Test SDF Network ; September 2015";

pub fn network_id(passphrase: &str) -> [u8; 32] {
    Sha256::digest(passphrase).into()
}

/// Attestor i's key. The seed is sha256("first-print test attestor {i}"), so
/// anyone can sign with it. The golden vectors are signed with the first three.
pub fn test_key(i: u32) -> SigningKey {
    let seed = Sha256::digest(format!("first-print test attestor {i}"));
    SigningKey::from_bytes(&seed.into())
}

pub fn pubkeys(env: &Env, keys: &[SigningKey]) -> Vec<BytesN<32>> {
    let public = |k: &SigningKey| BytesN::from_array(env, &k.verifying_key().to_bytes());
    Vec::from_iter(env, keys.iter().map(public))
}

/// A government-anchored input, posted 50 minutes after its release. `doc`
/// makes the hashes of the document and of the posting unique.
pub fn gov(env: &Env, label: &str, value: i128, released_at: u64, doc: u8) -> VintageInput {
    VintageInput {
        label: Symbol::new(env, label),
        value,
        released_at,
        doc_sha256: BytesN::from_array(env, &[doc; 32]),
        anchor: Anchor {
            tier: Tier::GovAnchored,
            tx_hash: BytesN::from_array(env, &[doc ^ 0xff; 32]),
            ledger: 65_000_000,
            posted_at: released_at + 3_000,
        },
        extractor: BytesN::from_array(env, &Sha256::digest("bea-gdp-headline/1").into()),
    }
}

/// The same without a posting: the anchor is all zeros.
pub fn attested(env: &Env, label: &str, value: i128, released_at: u64, doc: u8) -> VintageInput {
    VintageInput {
        anchor: Anchor {
            tier: Tier::AttestedOnly,
            tx_hash: BytesN::from_array(env, &[0; 32]),
            ledger: 0,
            posted_at: 0,
        },
        ..gov(env, label, value, released_at, doc)
    }
}

/// What attestors sign, besides the network `env` is on.
pub struct Claim<'a> {
    pub oracle: &'a Address,
    pub series: &'a Symbol,
    pub period: u32,
    /// Number of voided records for the label.
    pub attempt: u32,
    pub input: &'a VintageInput,
}

impl Claim<'_> {
    /// Attestor i signs with `keys[i]`.
    pub fn sign(&self, env: &Env, keys: &[SigningKey], signers: &[u32]) -> Vec<AttestorSig> {
        let claim = canonical_claim(
            env,
            &env.ledger().network_id(),
            self.oracle,
            self.series,
            self.period,
            self.attempt,
            self.input,
        );
        let message = claim_message(env, &claim).to_array();
        let sign = |&index: &u32| AttestorSig {
            index,
            sig: BytesN::from_array(env, &keys[index as usize].sign(&message).to_bytes()),
        };
        Vec::from_iter(env, signers.iter().map(sign))
    }
}
