//! The session token in the operating system's keychain (macOS Keychain, Windows Credential
//! Manager, Secret Service on Linux). The webview asks for it through commands; it is never written
//! to a file, a cookie or localStorage, and never logged.

use keyring::Entry;

const SERVICE: &str = "app.academorix.console";
const ACCOUNT: &str = "session-token";

fn entry() -> Result<Entry, String> {
  Entry::new(SERVICE, ACCOUNT).map_err(|e| format!("keychain unavailable: {e}"))
}

pub fn get() -> Result<Option<String>, String> {
  match entry()?.get_password() {
    Ok(token) => Ok(Some(token)),
    Err(keyring::Error::NoEntry) => Ok(None),
    Err(e) => Err(format!("keychain read failed: {e}")),
  }
}

pub fn set(token: &str) -> Result<(), String> {
  if token.is_empty() || token.len() > 512 {
    return Err("not a session token".into());
  }
  entry()?
    .set_password(token)
    .map_err(|e| format!("keychain write failed: {e}"))
}

pub fn clear() -> Result<(), String> {
  match entry()?.delete_credential() {
    Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
    Err(e) => Err(format!("keychain delete failed: {e}")),
  }
}
