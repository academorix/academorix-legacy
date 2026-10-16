//! Secrets in the operating system's keychain (macOS Keychain, Windows Credential Manager, Secret
//! Service on Linux): the session token and the check-in station's PIN record. The webview asks for
//! the token through commands; nothing here is ever written to a file, a cookie or localStorage, and
//! nothing is logged.
//!
//! The keychain *service* is the app identifier (`app.academorix.console`, or `….staging`), so the
//! two channels keep separate entries and can both be signed in on one computer.

use keyring::Entry;
use tauri::AppHandle;

pub const TOKEN_ACCOUNT: &str = "session-token";
pub const PIN_ACCOUNT: &str = "kiosk-pin";

fn entry(app: &AppHandle, account: &str) -> Result<Entry, String> {
  Entry::new(&app.config().identifier, account).map_err(|e| format!("keychain unavailable: {e}"))
}

pub fn get(app: &AppHandle, account: &str) -> Result<Option<String>, String> {
  match entry(app, account)?.get_password() {
    Ok(value) => Ok(Some(value)),
    Err(keyring::Error::NoEntry) => Ok(None),
    Err(e) => Err(format!("keychain read failed: {e}")),
  }
}

pub fn set(app: &AppHandle, account: &str, value: &str) -> Result<(), String> {
  entry(app, account)?
    .set_password(value)
    .map_err(|e| format!("keychain write failed: {e}"))
}

pub fn clear(app: &AppHandle, account: &str) -> Result<(), String> {
  match entry(app, account)?.delete_credential() {
    Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
    Err(e) => Err(format!("keychain delete failed: {e}")),
  }
}
