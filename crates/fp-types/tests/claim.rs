//! The bytes that attestors sign (SPEC §5.3, PLAN C2 and C13), written out by
//! hand.

use fp_types::{canonical_claim, Anchor, Tier, VintageInput};
use soroban_sdk::{Address, BytesN, Env, Symbol};

const ORACLE: &str = "CBF7B2LPLLVNHWCME4U2ZWRVAKH6W4SSFDTKVLHXTZYNNZ3CEIFH3LET";

#[test]
fn a_claim_is_its_fields_in_this_order() {
    let env = Env::default();
    let hash = |byte| BytesN::from_array(&env, &[byte; 32]);
    for (tier, tier_byte) in [(Tier::GovAnchored, 0), (Tier::AttestedOnly, 1)] {
        let input = VintageInput {
            label: Symbol::new(&env, "ADV"),
            value: -13,
            released_at: 1_793_277_000,
            doc_sha256: hash(0xd0),
            anchor: Anchor {
                tier,
                tx_hash: hash(0xa0),
                ledger: 65_000_000,
                posted_at: 1_793_280_000,
            },
            extractor: hash(0xe0),
        };
        let claim = canonical_claim(
            &env,
            &hash(0x1d),
            &Address::from_str(&env, ORACLE),
            &Symbol::new(&env, "US_REAL_GDP_SAAR"),
            20263,
            2,
            &input,
        );

        let fields: [(&str, &[u8]); 15] = [
            ("tag", b"FIRST_PRINT_CLAIM_V1"),
            ("network id", &[0x1d; 32]),
            ("oracle, 56 characters", ORACLE.as_bytes()),
            ("series, after its length", b"\x10US_REAL_GDP_SAAR"),
            ("period, a big-endian u32", &[0x00, 0x00, 0x4f, 0x27]),
            ("label, after its length", b"\x03ADV"),
            ("attempt, a u32", &[0, 0, 0, 2]),
            (
                "value, an i128 in two's complement",
                b"\xff\xff\xff\xff\xff\xff\xff\xff\xff\xff\xff\xff\xff\xff\xff\xf3",
            ),
            ("released_at, a u64", &[0, 0, 0, 0, 0x6a, 0xe3, 0x3c, 0x48]),
            ("document hash", &[0xd0; 32]),
            ("tier", &[tier_byte]),
            ("anchor transaction", &[0xa0; 32]),
            ("anchor ledger, a u32", &[0x03, 0xdf, 0xd2, 0x40]),
            ("posted_at, a u64", &[0, 0, 0, 0, 0x6a, 0xe3, 0x48, 0x00]),
            ("extractor", &[0xe0; 32]),
        ];
        let bytes: Vec<u8> = claim.iter().collect();
        let mut rest = bytes.as_slice();
        for (name, field) in fields {
            let (head, tail) = rest.split_at(field.len());
            assert_eq!(head, field, "{name}");
            rest = tail;
        }
        assert!(rest.is_empty(), "more bytes than fields");
    }
}
