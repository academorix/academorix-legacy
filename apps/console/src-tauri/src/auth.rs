//! Desktop sign-in (backlog 3D.4): the session token lives in the OS keychain, never in the
//! webview's storage. Sign-in happens in the system browser (OAuth / SSO / passkeys — WebAuthn
//! is unreliable across WKWebView / WebView2 / WebKitGTK) and returns by deep link
//! `academorix://auth/callback?code=…`; the webview receives the one-time code as an event and
//! exchanges it for a session token server-side. The token never travels in a URL.
use keyring::Entry;
use tauri::{AppHandle, Emitter};

const SERVICE: &str = "app.academorix.console";
const ACCOUNT: &str = "session-token";

fn entry() -> Result<Entry, String> {
  Entry::new(SERVICE, ACCOUNT).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn auth_get_token() -> Result<Option<String>, String> {
  match entry()?.get_password() {
    Ok(t) => Ok(Some(t)),
    Err(keyring::Error::NoEntry) => Ok(None),
    Err(e) => Err(e.to_string()),
  }
}

#[tauri::command]
pub fn auth_set_token(token: String) -> Result<(), String> {
  entry()?.set_password(&token).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn auth_clear_token() -> Result<(), String> {
  match entry()?.delete_credential() {
    Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
    Err(e) => Err(e.to_string()),
  }
}

/// Opens the sign-in page in the system browser. Only https (or http on localhost in dev).
#[tauri::command]
pub fn auth_open_browser(app: AppHandle, url: String) -> Result<(), String> {
  if !(url.starts_with("https://") || url.starts_with("http://localhost")) {
    return Err("sign-in url must be https".into());
  }
  tauri_plugin_opener::OpenerExt::opener(&app)
    .open_url(url, None::<&str>)
    .map_err(|e| e.to_string())
}

/// Extracts the one-time `code` from `academorix://auth/callback?code=…`; anything else is None.
pub fn callback_code(url: &str) -> Option<String> {
  let rest = url.strip_prefix("academorix://auth/callback?")?;
  rest
    .split('&')
    .find_map(|kv| kv.strip_prefix("code="))
    .filter(|c| {
      !c.is_empty() && c.len() <= 256 && c.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_')
    })
    .map(str::to_owned)
}

pub fn handle_url(app: &AppHandle, url: &str) {
  if let Some(code) = callback_code(url) {
    let _ = app.emit("auth://code", code);
  }
}

#[cfg(test)]
mod tests {
  use super::callback_code;

  #[test]
  fn parses_code_only_from_the_callback() {
    assert_eq!(callback_code("academorix://auth/callback?code=abc-1_2").as_deref(), Some("abc-1_2"));
    assert_eq!(callback_code("academorix://auth/callback?state=x&code=zz").as_deref(), Some("zz"));
    assert_eq!(callback_code("academorix://other?code=abc"), None);
    assert_eq!(callback_code("academorix://auth/callback?code="), None);
    assert_eq!(callback_code("academorix://auth/callback?code=a%20b"), None);
  }
}
