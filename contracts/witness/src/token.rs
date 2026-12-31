//! A job token of GitHub Actions: three parts in base64url with dots between
//! them. The second is what GitHub says about the job, in JSON, and the third
//! is GitHub's signature of the first two.

use soroban_sdk::{Bytes, BytesN};

/// Twice as long as GitHub's tokens usually are.
pub const MAX_TOKEN: usize = 4096;

pub struct Token {
    /// SHA-256 of what GitHub signed.
    pub hash: [u8; 32],
    pub signature: BytesN<256>,
    json: [u8; MAX_TOKEN],
    len: usize,
}

impl Token {
    /// `None` if it isn't made like a token. It says nothing before its
    /// signature is checked.
    pub fn read(token: &Bytes) -> Option<Token> {
        let env = token.env();
        let mut text = [0; MAX_TOKEN];
        let text = text.get_mut(..token.len() as usize)?;
        token.copy_into_slice(text);

        let mut dots = (0u32..).zip(text.iter()).filter(|(_, c)| **c == b'.');
        let (first, _) = dots.next()?;
        let (second, _) = dots.next()?;
        let mut signature = [0; 256];
        if decode(&text[second as usize + 1..], &mut signature)? != signature.len() {
            return None;
        }
        let mut json = [0; MAX_TOKEN];
        let len = decode(&text[first as usize + 1..second as usize], &mut json)?;
        Some(Token {
            hash: env.crypto().sha256(&token.slice(..second)).to_array(),
            signature: BytesN::from_array(env, &signature),
            json,
            len,
        })
    }

    /// The value of a text field, up to its closing quotation mark.
    ///
    /// Some values are chosen by whoever starts the job, the branch's name for
    /// one. None of them can pass for another field: JSON puts a backslash
    /// before every quotation mark in a value, and there is none in `"name":"`.
    pub fn field(&self, name: &str) -> Option<&[u8]> {
        let json = &self.json[..self.len];
        let value = (0..json.len()).find_map(|i| {
            json[i..]
                .strip_prefix(b"\"")?
                .strip_prefix(name.as_bytes())?
                .strip_prefix(b"\":\"")
        })?;
        value.split(|c| *c == b'"').next()
    }

    /// The value of a field that holds a number, which GitHub writes as text.
    pub fn number(&self, name: &str) -> Option<u64> {
        core::str::from_utf8(self.field(name)?).ok()?.parse().ok()
    }
}

/// Decodes base64url without padding, and returns how long the result is.
/// `None` if there is another character in it or no room for it.
fn decode(text: &[u8], out: &mut [u8]) -> Option<usize> {
    let (mut bits, mut held, mut len) = (0u32, 0, 0);
    for c in text {
        let six = match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'-' => 62,
            b'_' => 63,
            _ => return None,
        };
        bits = (bits << 6) + u32::from(six);
        held += 6;
        if held >= 8 {
            held -= 8;
            *out.get_mut(len)? = (bits >> held) as u8;
            len += 1;
        }
    }
    Some(len)
}
