//! RSA signatures with 2048-bit keys and SHA-256, the kind that GitHub signs
//! its job tokens with. Soroban has no function for them, so the arithmetic is
//! here. Everything in it is public, so it doesn't hide how long it takes.

use soroban_sdk::BytesN;

const LIMBS: usize = 64;
/// 2048 bits, the lowest limb first.
type Number = [u32; LIMBS];

/// What stands before a SHA-256 hash in a signed message (RFC 8017, 9.2).
const SHA256: [u8; 19] = [
    0x30, 0x31, 0x30, 0x0d, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 0x01, 0x05,
    0x00, 0x04, 0x20,
];

/// Whether this can be the modulus of a 2048-bit key: a full-length, odd number.
pub fn is_key(modulus: &BytesN<256>) -> bool {
    let n = number(&modulus.to_array());
    n[LIMBS - 1] >> 31 == 1 && n[0] & 1 == 1
}

/// Whether the holder of this key signed a message with this SHA-256 hash. The
/// public exponent is 65537, as in every key of GitHub's.
pub fn verify(modulus: &BytesN<256>, hash: &[u8; 32], signature: &BytesN<256>) -> bool {
    let n = number(&modulus.to_array());
    let s = number(&signature.to_array());
    // The whole message is compared, padding included, so there is nothing in
    // it that a forger could choose.
    less(&s, &n) && Modulus::new(n).power_65537(&s) == number(&message(hash))
}

/// The number that gets signed: 00 01 ff … ff 00, the prefix and the hash.
fn message(hash: &[u8; 32]) -> [u8; 256] {
    let mut m = [0xff; 256];
    m[..2].copy_from_slice(&[0, 1]);
    m[204] = 0;
    m[205..224].copy_from_slice(&SHA256);
    m[224..].copy_from_slice(hash);
    m
}

fn number(big_endian: &[u8; 256]) -> Number {
    let mut n = [0; LIMBS];
    for (limb, b) in n.iter_mut().zip(big_endian.rchunks_exact(4)) {
        *limb = u32::from_be_bytes([b[0], b[1], b[2], b[3]]);
    }
    n
}

fn less(a: &Number, b: &Number) -> bool {
    a.iter().rev().lt(b.iter().rev())
}

/// a − b, modulo 2^2048.
fn minus(a: &Number, b: &Number) -> Number {
    let mut out = [0; LIMBS];
    let mut borrow = 0;
    for ((o, a), b) in out.iter_mut().zip(a).zip(b) {
        let d = i64::from(*a) - i64::from(*b) + borrow;
        *o = d as u32;
        borrow = d >> 32;
    }
    out
}

/// Arithmetic modulo n by Montgomery's method: a number a is kept as a·R mod n,
/// with R = 2^2048, so that a product needs no division.
#[derive(Debug)]
struct Modulus {
    n: Number,
    /// −1/n modulo 2^32.
    inverse: u32,
}

impl Modulus {
    fn new(n: Number) -> Self {
        // 1 is right in the last bit. Every round doubles the right bits.
        let mut inverse = 1u32;
        for _ in 0..5 {
            inverse = inverse.wrapping_mul(2u32.wrapping_sub(n[0].wrapping_mul(inverse)));
        }
        Modulus {
            n,
            inverse: inverse.wrapping_neg(),
        }
    }

    /// a^65537.
    fn power_65537(&self, a: &Number) -> Number {
        // R mod n is R − n, because n has its highest bit set. Twice that is the
        // number 2 in Montgomery's form, and squaring it eleven times makes
        // 2^2048 of it, which is R in that form: R·R.
        let mut r2 = self.twice(&minus(&[0; LIMBS], &self.n));
        for _ in 0..11 {
            r2 = self.times(&r2, &r2);
        }
        let mut power = self.times(a, &r2);
        for _ in 0..16 {
            power = self.times(&power, &power);
        }
        // a itself isn't in Montgomery's form, so the product isn't either.
        self.times(&power, a)
    }

    /// a·b/R.
    fn times(&self, a: &Number, b: &Number) -> Number {
        let mut t = [0u32; LIMBS];
        let mut over = 0;
        for a in a {
            let a = u64::from(*a);
            let x = u64::from(t[0]) + a * u64::from(b[0]);
            // The multiple of n that makes the lowest limb zero, which is then
            // dropped.
            let m = u64::from((x as u32).wrapping_mul(self.inverse));
            let y = u64::from(x as u32) + m * u64::from(self.n[0]);
            let (mut carry, mut carry_n) = (x >> 32, y >> 32);
            for j in 1..LIMBS {
                let x = u64::from(t[j]) + a * u64::from(b[j]) + carry;
                let y = u64::from(x as u32) + m * u64::from(self.n[j]) + carry_n;
                t[j - 1] = y as u32;
                (carry, carry_n) = (x >> 32, y >> 32);
            }
            let top = over + carry + carry_n;
            t[LIMBS - 1] = top as u32;
            over = top >> 32;
        }
        self.reduced(over, t)
    }

    /// 2·a.
    fn twice(&self, a: &Number) -> Number {
        let mut out = [0; LIMBS];
        let mut over = 0;
        for (o, a) in out.iter_mut().zip(a) {
            *o = (a << 1) + over;
            over = a >> 31;
        }
        self.reduced(over.into(), out)
    }

    /// over·2^2048 + a, which is less than 2·n, modulo n.
    fn reduced(&self, over: u64, a: Number) -> Number {
        if over == 0 && less(&a, &self.n) {
            a
        } else {
            minus(&a, &self.n)
        }
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use num_bigint::BigUint;
    use proptest::prelude::*;

    fn big(n: &Number) -> BigUint {
        BigUint::from_slice(n)
    }

    /// Any 2048-bit number, those with runs of zeros and ones among them:
    /// that's where a carry gets lost.
    fn any_number() -> impl Strategy<Value = Number> {
        let limb = prop_oneof![Just(0u32), Just(1), Just(u32::MAX), any::<u32>()];
        prop::collection::vec(limb, LIMBS).prop_map(|v| v.try_into().unwrap())
    }

    fn any_modulus() -> impl Strategy<Value = Modulus> {
        any_number().prop_map(|mut n| {
            n[0] |= 1;
            n[LIMBS - 1] |= 1 << 31;
            Modulus::new(n)
        })
    }

    proptest! {
        #![proptest_config(ProptestConfig::with_cases(256))]

        #[test]
        fn a_product_is_what_a_big_number_library_says(m in any_modulus(), a in any_number(), b in any_number()) {
            let n = big(&m.n);
            let [a, b] = [a, b].map(|x| m.reduced(0, x));
            let r = BigUint::from(1u32) << 2048;
            let c = m.times(&a, &b);
            prop_assert!(big(&c) < n);
            prop_assert_eq!(big(&c) * r % &n, big(&a) * big(&b) % &n);
            prop_assert_eq!(big(&m.twice(&a)), big(&a) * 2u32 % &n);
        }

        #[test]
        fn a_power_is_what_a_big_number_library_says(m in any_modulus(), a in any_number()) {
            let a = m.reduced(0, a);
            let expected = big(&a).modpow(&BigUint::from(65537u32), &big(&m.n));
            prop_assert_eq!(big(&m.power_65537(&a)), expected);
        }
    }
}
