//! Parse and build `otpauth://totp/...` URIs (the format encoded in 2FA QR codes).
//!
//! Reference: https://github.com/google/google-authenticator/wiki/Key-Uri-Format

use url::Url;

use crate::error::{AppError, Result};
use crate::totp::Algorithm;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ParsedOtp {
    pub issuer: String,
    pub account: String,
    pub secret: String,
    pub algorithm: Algorithm,
    pub digits: u32,
    pub period: u64,
}

/// Percent-decode a path label segment (does NOT treat `+` as space).
fn pct_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(b) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(b);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Percent-encode per RFC 3986 unreserved set (used when rebuilding a URI).
fn pct_encode(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for &b in s.as_bytes() {
        let c = b as char;
        if c.is_ascii_alphanumeric() || matches!(c, '-' | '.' | '_' | '~') {
            out.push(c);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

pub fn parse(uri: &str) -> Result<ParsedOtp> {
    let url = Url::parse(uri.trim()).map_err(|e| AppError::Uri(e.to_string()))?;
    if url.scheme() != "otpauth" {
        return Err(AppError::Uri("scheme must be otpauth://".into()));
    }
    let kind = url.host_str().unwrap_or_default().to_ascii_lowercase();
    if kind != "totp" {
        return Err(AppError::Uri(format!(
            "unsupported type '{kind}' (only totp)"
        )));
    }

    // Label = path without the leading '/', shaped "Issuer:Account" or "Account".
    let raw_label = pct_decode(url.path().trim_start_matches('/'));
    let (label_issuer, account) = match raw_label.split_once(':') {
        Some((iss, acct)) => (iss.trim().to_string(), acct.trim().to_string()),
        None => (String::new(), raw_label.trim().to_string()),
    };

    let mut secret = None;
    let mut query_issuer = None;
    let mut algorithm = Algorithm::Sha1;
    let mut digits = 6u32;
    let mut period = 30u64;

    for (k, v) in url.query_pairs() {
        match k.as_ref() {
            "secret" => secret = Some(v.into_owned()),
            "issuer" => query_issuer = Some(v.into_owned()),
            "algorithm" => {
                algorithm = Algorithm::parse(&v)
                    .ok_or_else(|| AppError::Uri(format!("unknown algorithm '{v}'")))?;
            }
            "digits" => {
                digits = v
                    .parse()
                    .map_err(|_| AppError::Uri(format!("bad digits '{v}'")))?;
            }
            "period" => {
                period = v
                    .parse()
                    .map_err(|_| AppError::Uri(format!("bad period '{v}'")))?;
            }
            _ => {}
        }
    }

    let secret = secret.ok_or_else(|| AppError::Uri("missing secret".into()))?;
    // The query `issuer` is authoritative; fall back to the label prefix.
    let issuer = query_issuer
        .filter(|s| !s.is_empty())
        .unwrap_or(label_issuer);

    Ok(ParsedOtp {
        issuer,
        account,
        secret,
        algorithm,
        digits,
        period,
    })
}

pub fn build(p: &ParsedOtp) -> String {
    let label = if p.issuer.is_empty() {
        pct_encode(&p.account)
    } else {
        format!("{}:{}", pct_encode(&p.issuer), pct_encode(&p.account))
    };
    format!(
        "otpauth://totp/{label}?secret={}&issuer={}&algorithm={}&digits={}&period={}",
        p.secret,
        pct_encode(&p.issuer),
        p.algorithm.as_str(),
        p.digits,
        p.period,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_full_uri() {
        let p = parse(
            "otpauth://totp/GitHub:varun@gmail.com?secret=JBSWY3DPEHPK3PXP&issuer=GitHub&algorithm=SHA256&digits=8&period=60",
        )
        .unwrap();
        assert_eq!(p.issuer, "GitHub");
        assert_eq!(p.account, "varun@gmail.com");
        assert_eq!(p.secret, "JBSWY3DPEHPK3PXP");
        assert_eq!(p.algorithm, Algorithm::Sha256);
        assert_eq!(p.digits, 8);
        assert_eq!(p.period, 60);
    }

    #[test]
    fn applies_defaults_and_label_issuer() {
        let p = parse("otpauth://totp/Acme%20Co:bob?secret=JBSWY3DPEHPK3PXP").unwrap();
        assert_eq!(p.issuer, "Acme Co");
        assert_eq!(p.account, "bob");
        assert_eq!(p.algorithm, Algorithm::Sha1);
        assert_eq!(p.digits, 6);
        assert_eq!(p.period, 30);
    }

    #[test]
    fn rejects_non_otpauth_and_missing_secret() {
        assert!(parse("https://example.com").is_err());
        assert!(parse("otpauth://totp/Foo:bar").is_err());
        assert!(parse("otpauth://hotp/Foo:bar?secret=AAAA").is_err());
    }

    #[test]
    fn round_trips_through_build_and_parse() {
        let original = ParsedOtp {
            issuer: "Proton".into(),
            account: "varun@proton.me".into(),
            secret: "JBSWY3DPEHPK3PXP".into(),
            algorithm: Algorithm::Sha512,
            digits: 6,
            period: 30,
        };
        let reparsed = parse(&build(&original)).unwrap();
        assert_eq!(original, reparsed);
    }
}
