//! The check-in station's lock PIN (spec 059 R4, D-5). The PIN never reaches the webview after it
//! is set: Rust keeps a salted PBKDF2-HMAC-SHA256 hash (plus the wrong-try counter) in the OS
//! keychain, compares in constant time and answers only "ok" or "wait N seconds".
//!
//! Five wrong tries in a row close the keypad for 30 s, doubling to at most 5 minutes; the counter
//! lives in the keychain record, so quitting and relaunching does not reset it. Signing out (or in
//! again) clears the record: that is how a forgotten PIN is cured.

use std::time::{SystemTime, UNIX_EPOCH};

use pbkdf2::pbkdf2_hmac;
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use subtle::ConstantTimeEq;

const ITERATIONS: u32 = 150_000;
/// Wrong PINs allowed before the keypad waits.
const FREE_ATTEMPTS: u32 = 5;
const MAX_LOCK_SECS: u64 = 300;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Record {
  /// Hex of 16 random bytes.
  salt: String,
  /// Hex of the 32-byte derived key.
  hash: String,
  iterations: u32,
  /// Wrong tries in a row.
  failures: u32,
  /// Unix seconds before which the keypad is closed (0 = open).
  locked_until: u64,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Verdict {
  pub ok: bool,
  /// Seconds the keypad stays closed (0 = open).
  pub retry_after: u64,
}

pub fn now_secs() -> u64 {
  SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// 4 to 8 ASCII digits.
pub fn valid_pin(pin: &str) -> bool {
  (4..=8).contains(&pin.len()) && pin.bytes().all(|b| b.is_ascii_digit())
}

/// How long the keypad is closed after `failures` wrong PINs in a row.
pub fn lockout_secs(failures: u32) -> u64 {
  if failures < FREE_ATTEMPTS {
    return 0;
  }
  let doublings = (failures - FREE_ATTEMPTS).min(8);
  (30u64 << doublings).min(MAX_LOCK_SECS)
}

fn hex(bytes: &[u8]) -> String {
  bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn unhex(text: &str) -> Option<Vec<u8>> {
  if text.len() % 2 != 0 || !text.is_ascii() {
    return None;
  }
  (0..text.len())
    .step_by(2)
    .map(|i| u8::from_str_radix(&text[i..i + 2], 16).ok())
    .collect()
}

fn derive(pin: &str, salt: &[u8], iterations: u32) -> [u8; 32] {
  let mut out = [0u8; 32];
  pbkdf2_hmac::<Sha256>(pin.as_bytes(), salt, iterations, &mut out);
  out
}

/// A record for a new PIN with a fresh random salt.
pub fn create(pin: &str) -> Result<Record, String> {
  if !valid_pin(pin) {
    return Err("PIN must be 4 to 8 digits".into());
  }
  let mut salt = [0u8; 16];
  getrandom::getrandom(&mut salt).map_err(|e| format!("no randomness: {e}"))?;
  Ok(Record {
    salt: hex(&salt),
    hash: hex(&derive(pin, &salt, ITERATIONS)),
    iterations: ITERATIONS,
    failures: 0,
    locked_until: 0,
  })
}

/// Check `pin` against `record` at time `now`, updating the counter. The caller stores the
/// returned record. While the keypad is closed the PIN is not even compared.
pub fn verify(record: &Record, pin: &str, now: u64) -> (Verdict, Record) {
  let mut next = record.clone();
  if record.locked_until > now {
    return (Verdict { ok: false, retry_after: record.locked_until - now }, next);
  }
  let matches = valid_pin(pin)
    && unhex(&record.salt)
      .zip(unhex(&record.hash))
      .map(|(salt, hash)| {
        bool::from(derive(pin, &salt, record.iterations).as_slice().ct_eq(hash.as_slice()))
      })
      .unwrap_or(false);
  if matches {
    next.failures = 0;
    next.locked_until = 0;
    return (Verdict { ok: true, retry_after: 0 }, next);
  }
  next.failures = record.failures.saturating_add(1);
  let wait = lockout_secs(next.failures);
  next.locked_until = if wait > 0 { now + wait } else { 0 };
  (Verdict { ok: false, retry_after: wait }, next)
}

/// Seconds the keypad is closed at `now`.
pub fn retry_after(record: &Record, now: u64) -> u64 {
  record.locked_until.saturating_sub(now)
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn only_four_to_eight_digits() {
    assert!(valid_pin("4821"));
    assert!(valid_pin("12345678"));
    assert!(!valid_pin("123"));
    assert!(!valid_pin("123456789"));
    assert!(!valid_pin("12a4"));
    assert!(!valid_pin("١٢٣٤"));
    assert!(create("12").is_err());
  }

  #[test]
  fn the_record_never_holds_the_pin_and_each_record_has_its_own_salt() {
    let a = create("4821").unwrap();
    let b = create("4821").unwrap();
    assert!(!serde_json::to_string(&a).unwrap().contains("4821"));
    assert_ne!(a.salt, b.salt);
    assert_ne!(a.hash, b.hash);
  }

  #[test]
  fn right_pin_opens_and_clears_the_counter() {
    let r = create("4821").unwrap();
    let (v, r) = verify(&r, "4822", 100);
    assert_eq!(v, Verdict { ok: false, retry_after: 0 });
    assert_eq!(r.failures, 1);
    let (v, r) = verify(&r, "4821", 101);
    assert!(v.ok);
    assert_eq!(r.failures, 0);
  }

  #[test]
  fn five_wrong_tries_close_the_keypad_even_for_the_right_pin() {
    let mut r = create("4821").unwrap();
    for i in 0..4 {
      let (v, next) = verify(&r, "0000", 1000 + i);
      assert_eq!(v.retry_after, 0);
      r = next;
    }
    let (v, r) = verify(&r, "0000", 1010);
    assert_eq!(v, Verdict { ok: false, retry_after: 30 });
    // closed: the right PIN is refused, and the wait counts down
    let (v, r) = verify(&r, "4821", 1020);
    assert_eq!(v, Verdict { ok: false, retry_after: 20 });
    assert_eq!(retry_after(&r, 1020), 20);
    // open again after the wait
    let (v, _) = verify(&r, "4821", 1041);
    assert!(v.ok);
  }

  #[test]
  fn the_wait_doubles_up_to_five_minutes() {
    assert_eq!(lockout_secs(4), 0);
    assert_eq!(lockout_secs(5), 30);
    assert_eq!(lockout_secs(6), 60);
    assert_eq!(lockout_secs(7), 120);
    assert_eq!(lockout_secs(9), 300);
    assert_eq!(lockout_secs(u32::MAX), 300);
  }

  #[test]
  fn a_damaged_record_never_opens() {
    let mut r = create("4821").unwrap();
    r.hash = "zz".into();
    let (v, _) = verify(&r, "4821", 1);
    assert!(!v.ok);
  }
}
