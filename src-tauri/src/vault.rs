//! Encrypted-at-rest vault.
//!
//! Design (from the SnipAuth brainstorm): a single random 256-bit master key is
//! stored in the OS keychain (macOS Keychain / Windows Credential Manager /
//! Linux Secret Service via `keyring`). The entry list is serialized to JSON and
//! encrypted with ChaCha20-Poly1305 under that key, then written to one file in
//! the app data dir. Secrets never touch disk in plaintext.

use std::path::PathBuf;

use chacha20poly1305::aead::{Aead, KeyInit};
use chacha20poly1305::{ChaCha20Poly1305, Key, Nonce};
use rand::{rngs::OsRng, RngCore};
use serde::{Deserialize, Serialize};

use crate::error::{AppError, Result};
use crate::otpauth::ParsedOtp;
use crate::totp::Algorithm;

const KEYCHAIN_SERVICE: &str = "dev.snipauth.vault";
const KEYCHAIN_USER: &str = "master-key";
/// File header: magic + format version, so we can evolve the format later.
const MAGIC: &[u8; 9] = b"SNIPAUTH1";
const NONCE_LEN: usize = 12;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Entry {
    pub id: String,
    pub issuer: String,
    pub account: String,
    pub secret: String,
    pub algorithm: Algorithm,
    pub digits: u32,
    pub period: u64,
    /// Pinned to the menu bar. Absent in vaults saved before favourites.
    #[serde(default)]
    pub favorite: bool,
}

impl Entry {
    pub fn from_parsed(p: ParsedOtp) -> Self {
        Entry {
            id: random_id(),
            issuer: p.issuer,
            account: p.account,
            secret: p.secret,
            algorithm: p.algorithm,
            digits: p.digits,
            period: p.period,
            favorite: false,
        }
    }
}

pub struct Vault {
    path: PathBuf,
    key: [u8; 32],
    entries: Vec<Entry>,
}

impl Vault {
    /// Open (or create) the vault at `path`, loading the master key from the
    /// keychain and creating it on first run.
    pub fn open(path: PathBuf) -> Result<Self> {
        let key = load_or_create_key()?;
        let entries = if path.exists() {
            let data = std::fs::read(&path)?;
            let plaintext = decrypt(&key, &data)?;
            serde_json::from_slice(&plaintext)?
        } else {
            Vec::new()
        };
        Ok(Vault { path, key, entries })
    }

    pub fn entries(&self) -> &[Entry] {
        &self.entries
    }

    pub fn get(&self, id: &str) -> Option<&Entry> {
        self.entries.iter().find(|e| e.id == id)
    }

    pub fn add(&mut self, entry: Entry) -> Result<Entry> {
        self.entries.push(entry.clone());
        self.save()?;
        Ok(entry)
    }

    pub fn delete(&mut self, id: &str) -> Result<()> {
        let before = self.entries.len();
        self.entries.retain(|e| e.id != id);
        if self.entries.len() == before {
            return Err(AppError::NotFound(id.to_string()));
        }
        self.save()
    }

    pub fn update_labels(&mut self, id: &str, issuer: String, account: String) -> Result<Entry> {
        let entry = self
            .entries
            .iter_mut()
            .find(|e| e.id == id)
            .ok_or_else(|| AppError::NotFound(id.to_string()))?;
        entry.issuer = issuer;
        entry.account = account;
        let updated = entry.clone();
        self.save()?;
        Ok(updated)
    }

    pub fn set_favorite(&mut self, id: &str, favorite: bool) -> Result<Entry> {
        let updated = set_favorite_in(&mut self.entries, id, favorite)?;
        self.save()?;
        Ok(updated)
    }

    /// Reorder entries to match `ids` (the user's drag order) and persist.
    pub fn reorder(&mut self, ids: &[String]) -> Result<()> {
        apply_order(&mut self.entries, ids);
        self.save()
    }

    fn save(&self) -> Result<()> {
        if let Some(parent) = self.path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let plaintext = serde_json::to_vec(&self.entries)?;
        let data = encrypt(&self.key, &plaintext)?;
        std::fs::write(&self.path, data)?;
        Ok(())
    }
}

fn set_favorite_in(entries: &mut [Entry], id: &str, favorite: bool) -> Result<Entry> {
    let entry = entries
        .iter_mut()
        .find(|e| e.id == id)
        .ok_or_else(|| AppError::NotFound(id.to_string()))?;
    entry.favorite = favorite;
    Ok(entry.clone())
}

/// Put entries in the order `ids` gives. Unknown or repeated ids are ignored,
/// and entries `ids` doesn't mention keep their relative order at the end, so
/// a stale order from the UI can never drop an entry.
fn apply_order(entries: &mut Vec<Entry>, ids: &[String]) {
    let mut rest = std::mem::take(entries);
    for id in ids {
        if let Some(pos) = rest.iter().position(|e| &e.id == id) {
            entries.push(rest.remove(pos));
        }
    }
    entries.append(&mut rest);
}

fn load_or_create_key() -> Result<[u8; 32]> {
    let entry = keyring::Entry::new(KEYCHAIN_SERVICE, KEYCHAIN_USER)?;
    match entry.get_password() {
        Ok(hex) => hex_to_key(&hex),
        Err(keyring::Error::NoEntry) => {
            let mut key = [0u8; 32];
            OsRng.fill_bytes(&mut key);
            entry.set_password(&key_to_hex(&key))?;
            Ok(key)
        }
        Err(e) => Err(e.into()),
    }
}

fn encrypt(key: &[u8; 32], plaintext: &[u8]) -> Result<Vec<u8>> {
    let cipher = ChaCha20Poly1305::new(Key::from_slice(key));
    let mut nonce = [0u8; NONCE_LEN];
    OsRng.fill_bytes(&mut nonce);
    let ciphertext = cipher
        .encrypt(Nonce::from_slice(&nonce), plaintext)
        .map_err(|_| AppError::Crypto)?;
    let mut out = Vec::with_capacity(MAGIC.len() + NONCE_LEN + ciphertext.len());
    out.extend_from_slice(MAGIC);
    out.extend_from_slice(&nonce);
    out.extend_from_slice(&ciphertext);
    Ok(out)
}

fn decrypt(key: &[u8; 32], data: &[u8]) -> Result<Vec<u8>> {
    let header = MAGIC.len() + NONCE_LEN;
    if data.len() < header || &data[..MAGIC.len()] != MAGIC {
        return Err(AppError::Crypto);
    }
    let nonce = &data[MAGIC.len()..header];
    let ciphertext = &data[header..];
    let cipher = ChaCha20Poly1305::new(Key::from_slice(key));
    cipher
        .decrypt(Nonce::from_slice(nonce), ciphertext)
        .map_err(|_| AppError::Crypto)
}

fn random_id() -> String {
    let mut bytes = [0u8; 16];
    OsRng.fill_bytes(&mut bytes);
    key_to_hex(&bytes)
}

fn key_to_hex(bytes: &[u8]) -> String {
    let mut s = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        s.push_str(&format!("{b:02x}"));
    }
    s
}

fn hex_to_key(hex: &str) -> Result<[u8; 32]> {
    let hex = hex.trim();
    if hex.len() != 64 {
        return Err(AppError::Crypto);
    }
    let mut key = [0u8; 32];
    for (i, slot) in key.iter_mut().enumerate() {
        *slot = u8::from_str_radix(&hex[i * 2..i * 2 + 2], 16).map_err(|_| AppError::Crypto)?;
    }
    Ok(key)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encrypt_decrypt_round_trip() {
        let mut key = [0u8; 32];
        OsRng.fill_bytes(&mut key);
        let plaintext = b"the quick brown fox";
        let blob = encrypt(&key, plaintext).unwrap();
        assert_eq!(&blob[..MAGIC.len()], MAGIC);
        assert_eq!(decrypt(&key, &blob).unwrap(), plaintext);
    }

    #[test]
    fn wrong_key_fails_to_decrypt() {
        let mut key = [0u8; 32];
        OsRng.fill_bytes(&mut key);
        let blob = encrypt(&key, b"secret").unwrap();
        let mut other = key;
        other[0] ^= 0xff;
        assert!(decrypt(&other, &blob).is_err());
    }

    fn entry(id: &str) -> Entry {
        Entry {
            id: id.into(),
            issuer: id.into(),
            account: String::new(),
            secret: "JBSWY3DPEHPK3PXP".into(),
            algorithm: Algorithm::Sha1,
            digits: 6,
            period: 30,
            favorite: false,
        }
    }

    #[test]
    fn entries_saved_before_favourites_load_as_not_favourite() {
        let json = r#"[{"id":"a","issuer":"A","account":"","secret":"JBSWY3DPEHPK3PXP",
            "algorithm":"SHA1","digits":6,"period":30}]"#;
        let list: Vec<Entry> = serde_json::from_str(json).unwrap();
        assert!(!list[0].favorite);
    }

    #[test]
    fn set_favorite_flags_only_that_entry() {
        let mut list = vec![entry("a"), entry("b")];
        assert!(set_favorite_in(&mut list, "b", true).is_ok());
        assert_eq!(
            list.iter().map(|e| e.favorite).collect::<Vec<_>>(),
            [false, true]
        );
        assert!(set_favorite_in(&mut list, "zz", true).is_err());
    }

    fn ids(entries: &[Entry]) -> Vec<&str> {
        entries.iter().map(|e| e.id.as_str()).collect()
    }

    #[test]
    fn apply_order_follows_given_ids() {
        let mut list = vec![entry("a"), entry("b"), entry("c")];
        apply_order(&mut list, &["c".into(), "a".into(), "b".into()]);
        assert_eq!(ids(&list), ["c", "a", "b"]);
    }

    #[test]
    fn apply_order_keeps_unlisted_entries_at_the_end() {
        // e.g. an entry added by a capture while the list was being dragged
        let mut list = vec![entry("a"), entry("b"), entry("c"), entry("d")];
        apply_order(&mut list, &["b".into(), "a".into()]);
        assert_eq!(ids(&list), ["b", "a", "c", "d"]);
    }

    #[test]
    fn apply_order_ignores_unknown_and_duplicate_ids() {
        let mut list = vec![entry("a"), entry("b")];
        apply_order(&mut list, &["x".into(), "b".into(), "b".into(), "a".into()]);
        assert_eq!(ids(&list), ["b", "a"]);
    }

    #[test]
    fn hex_round_trips() {
        let mut key = [0u8; 32];
        OsRng.fill_bytes(&mut key);
        assert_eq!(hex_to_key(&key_to_hex(&key)).unwrap(), key);
    }
}
