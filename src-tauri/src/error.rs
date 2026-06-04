//! Unified error type. Implements `Serialize` so commands can return it to the
//! frontend as a plain string.

use serde::{Serialize, Serializer};

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("serialization error: {0}")]
    Serde(#[from] serde_json::Error),
    #[error("keychain error: {0}")]
    Keyring(#[from] keyring::Error),
    #[error("vault encryption/decryption failed")]
    Crypto,
    #[error("invalid base32 secret")]
    Base32,
    #[error("invalid otpauth URI: {0}")]
    Uri(String),
    #[error("entry not found: {0}")]
    NotFound(String),
    #[error("screen capture failed: {0}")]
    Capture(String),
    #[error("no QR code found in selection")]
    NoQr,
    #[error("{0}")]
    Other(String),
}

impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, s: S) -> std::result::Result<S::Ok, S::Error> {
        s.serialize_str(&self.to_string())
    }
}

pub type Result<T> = std::result::Result<T, AppError>;
