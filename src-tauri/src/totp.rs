//! RFC 6238 TOTP (and the RFC 4226 HOTP it builds on).
//!
//! `generate` is the single entry point used by the rest of the app; it honors
//! the algorithm, digit count, and period parsed from the `otpauth://` URI.

use hmac::{Hmac, Mac};
use sha1::Sha1;
use sha2::{Sha256, Sha512};

use crate::error::{AppError, Result};

#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub enum Algorithm {
    #[serde(rename = "SHA1")]
    Sha1,
    #[serde(rename = "SHA256")]
    Sha256,
    #[serde(rename = "SHA512")]
    Sha512,
}

impl Algorithm {
    pub fn parse(s: &str) -> Option<Self> {
        match s.trim().to_ascii_uppercase().as_str() {
            "SHA1" => Some(Self::Sha1),
            "SHA256" => Some(Self::Sha256),
            "SHA512" => Some(Self::Sha512),
            _ => None,
        }
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Sha1 => "SHA1",
            Self::Sha256 => "SHA256",
            Self::Sha512 => "SHA512",
        }
    }
}

fn hmac_sha1(key: &[u8], msg: &[u8]) -> Vec<u8> {
    let mut mac = Hmac::<Sha1>::new_from_slice(key).expect("HMAC accepts any key length");
    mac.update(msg);
    mac.finalize().into_bytes().to_vec()
}

fn hmac_sha256(key: &[u8], msg: &[u8]) -> Vec<u8> {
    let mut mac = Hmac::<Sha256>::new_from_slice(key).expect("HMAC accepts any key length");
    mac.update(msg);
    mac.finalize().into_bytes().to_vec()
}

fn hmac_sha512(key: &[u8], msg: &[u8]) -> Vec<u8> {
    let mut mac = Hmac::<Sha512>::new_from_slice(key).expect("HMAC accepts any key length");
    mac.update(msg);
    mac.finalize().into_bytes().to_vec()
}

/// RFC 4226 HOTP: truncate the HMAC of the 8-byte big-endian counter.
fn hotp(secret: &[u8], counter: u64, algo: Algorithm, digits: u32) -> u32 {
    let msg = counter.to_be_bytes();
    let hash = match algo {
        Algorithm::Sha1 => hmac_sha1(secret, &msg),
        Algorithm::Sha256 => hmac_sha256(secret, &msg),
        Algorithm::Sha512 => hmac_sha512(secret, &msg),
    };
    let offset = (hash[hash.len() - 1] & 0x0f) as usize;
    let bin = ((u32::from(hash[offset]) & 0x7f) << 24)
        | (u32::from(hash[offset + 1]) << 16)
        | (u32::from(hash[offset + 2]) << 8)
        | u32::from(hash[offset + 3]);
    bin % 10u32.pow(digits)
}

/// Decode a Base32 (RFC 4648) secret, tolerating spaces and `=` padding.
pub fn decode_secret(secret: &str) -> Result<Vec<u8>> {
    let cleaned: String = secret
        .chars()
        .filter(|c| !c.is_whitespace() && *c != '=')
        .collect::<String>()
        .to_ascii_uppercase();
    base32::decode(base32::Alphabet::Rfc4648 { padding: false }, &cleaned).ok_or(AppError::Base32)
}

/// RFC 6238 TOTP for the given UNIX time, zero-padded to `digits`.
pub fn generate(
    secret: &[u8],
    unix_time: u64,
    period: u64,
    algo: Algorithm,
    digits: u32,
) -> String {
    // Clamp to a sane range: 10^digits must fit in u32, and 0 digits is meaningless.
    let digits = digits.clamp(1, 9);
    let counter = unix_time / period.max(1);
    let code = hotp(secret, counter, algo, digits);
    format!("{:0width$}", code, width = digits as usize)
}

#[cfg(test)]
mod tests {
    use super::*;

    // RFC 6238 Appendix B test vectors (8-digit codes).
    // SHA1 seed = ASCII "12345678901234567890" (20 bytes).
    const SEED_SHA1: &[u8] = b"12345678901234567890";
    // SHA256 seed = 32 bytes, SHA512 seed = 64 bytes (the ASCII seed repeated).
    const SEED_SHA256: &[u8] = b"12345678901234567890123456789012";
    const SEED_SHA512: &[u8] = b"1234567890123456789012345678901234567890123456789012345678901234";

    #[test]
    fn rfc6238_sha1_vectors() {
        let cases = [
            (59u64, "94287082"),
            (1111111109, "07081804"),
            (1111111111, "14050471"),
            (1234567890, "89005924"),
            (2000000000, "69279037"),
            (20000000000, "65353130"),
        ];
        for (t, expected) in cases {
            assert_eq!(
                generate(SEED_SHA1, t, 30, Algorithm::Sha1, 8),
                expected,
                "t={t}"
            );
        }
    }

    #[test]
    fn rfc6238_sha256_vectors() {
        let cases = [
            (59u64, "46119246"),
            (1111111109, "68084774"),
            (2000000000, "90698825"),
        ];
        for (t, expected) in cases {
            assert_eq!(
                generate(SEED_SHA256, t, 30, Algorithm::Sha256, 8),
                expected,
                "t={t}"
            );
        }
    }

    #[test]
    fn rfc6238_sha512_vectors() {
        let cases = [
            (59u64, "90693936"),
            (1111111109, "25091201"),
            (2000000000, "38618901"),
        ];
        for (t, expected) in cases {
            assert_eq!(
                generate(SEED_SHA512, t, 30, Algorithm::Sha512, 8),
                expected,
                "t={t}"
            );
        }
    }

    #[test]
    fn six_digit_codes_are_zero_padded() {
        // A code that needs leading zeros must keep its width.
        let code = generate(SEED_SHA1, 1111111109, 30, Algorithm::Sha1, 6);
        assert_eq!(code.len(), 6);
    }

    #[test]
    fn pathological_digit_counts_do_not_panic() {
        // A malformed otpauth URI could specify absurd digit counts; clamp them
        // instead of overflowing 10^digits.
        for d in [0u32, 10, 20, u32::MAX] {
            let code = generate(SEED_SHA1, 59, 30, Algorithm::Sha1, d);
            assert!(!code.is_empty() && code.len() <= 9);
        }
    }

    #[test]
    fn base32_decoding_tolerates_spaces_and_padding() {
        let a = decode_secret("JBSWY3DPEHPK3PXP").unwrap();
        let b = decode_secret("jbsw y3dp ehpk 3pxp").unwrap();
        let c = decode_secret("JBSWY3DPEHPK3PXP===").unwrap();
        assert_eq!(a, b);
        assert_eq!(a, c);
    }
}
