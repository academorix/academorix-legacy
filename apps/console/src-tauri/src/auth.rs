//! Desktop sign-in (backlog 3D.4).
//!
//! * The session is a Better Auth bearer token in the OS keychain (macOS Keychain, Windows
//!   Credential Manager, Linux Secret Service) — never a cookie or `localStorage` in the webview.
//! * Sign-in happens in the SYSTEM browser (passkeys / OAuth / SSO differ per webview and often
//!   fail in WKWebView, WebView2 or WebKitGTK) and returns by the deep link
//!   `academorix://auth/callback?code=…&state=…`. The link carries a one-time code, never a token;
//!   the code is useless without the PKCE verifier that stays in the webview's memory, so another
//!   program registered for the same scheme gains nothing (`@academorix/identity/desktop`).
//! * The token is handed to the webview's JavaScript (it sends it as the API bearer), so the
//!   defences are the app's CSP, bundled-only assets, and per-command capabilities
//!   (`build.rs` → `capabilities/default.json`): only the `main` window may call these commands.
use std::sync::Mutex;

use keyring::Entry;
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};
use url::Url;

use crate::shell::{focus_main, MAIN_WINDOW};

const SERVICE: &str = "app.academorix.console";
const ACCOUNT: &str = "session-token";
/// A Better Auth session token is ~64 characters; anything near this is not one.
const MAX_TOKEN_LEN: usize = 4096;
/// The page of the console that signs in and hands the result back (`DESKTOP_AUTHORIZE_PATH`).
const AUTHORIZE_PATH: &str = "/desktop/authorize";
/// Hosts the console is served from; a workspace host is `<slug>.<apex>`. A build for another
/// domain sets `ACADEMORIX_CONSOLE_APEXES` (comma separated) at compile time.
/// `console.` stays for old builds and links (it 301s to `app.`); staging keeps its hosts (ADR 0014 §3).
const DEFAULT_APEXES: [&str; 2] = ["console.academorix.com", "staging.console.academorix.com"];
/// Production hosts are one label under this domain: `app.`, `auth.`, `<slug>.` (ADR 0014 §1–2).
const TENANT_APEX: &str = "academorix.com";

/// The token for this run: read once from the keychain, so the OS isn't asked on every request,
/// and the only copy when the keychain can't be written (no Secret Service on a headless Linux).
#[derive(Default)]
pub struct SessionCache(Mutex<Option<String>>);

fn entry() -> Result<Entry, String> {
  Entry::new(SERVICE, ACCOUNT).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn auth_get_token(cache: State<'_, SessionCache>) -> Result<Option<String>, String> {
  let mut held = cache.0.lock().map_err(|_| "session cache poisoned".to_string())?;
  if held.is_some() {
    return Ok(held.clone());
  }
  match entry()?.get_password() {
    Ok(t) => {
      *held = Some(t.clone());
      Ok(Some(t))
    }
    Err(keyring::Error::NoEntry) => Ok(None),
    Err(e) => Err(e.to_string()),
  }
}

/// Stores the token. Answers whether it reached the keychain (`false` = kept for this run only).
#[tauri::command]
pub fn auth_set_token(cache: State<'_, SessionCache>, token: String) -> Result<bool, String> {
  if token.is_empty() || token.len() > MAX_TOKEN_LEN {
    return Err("not a session token".into());
  }
  *cache.0.lock().map_err(|_| "session cache poisoned".to_string())? = Some(token.clone());
  match entry().and_then(|e| e.set_password(&token).map_err(|e| e.to_string())) {
    Ok(()) => Ok(true),
    Err(e) => {
      // The person stays signed in until they quit; the next launch asks them to sign in again.
      log::warn!("keychain unavailable, session kept in memory only: {e}");
      Ok(false)
    }
  }
}

#[tauri::command]
pub fn auth_clear_token(cache: State<'_, SessionCache>) -> Result<(), String> {
  *cache.0.lock().map_err(|_| "session cache poisoned".to_string())? = None;
  match entry()?.delete_credential() {
    Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
    Err(e) => Err(e.to_string()),
  }
}

fn extra_apexes() -> impl Iterator<Item = &'static str> {
  option_env!("ACADEMORIX_CONSOLE_APEXES")
    .unwrap_or("")
    .split(',')
    .map(str::trim)
    .filter(|a| !a.is_empty())
}

/// Whether `host` is the console (or one of its workspace hosts).
fn console_host(host: &str) -> bool {
  // ADR 0014 §1–2: `app.`, `auth.` and `<slug>.` are one label under the registrable domain.
  let one_label = host
    .strip_suffix(TENANT_APEX)
    .and_then(|p| p.strip_suffix('.'))
    .is_some_and(|label| !label.is_empty() && !label.contains('.'));
  one_label
    || DEFAULT_APEXES
      .into_iter()
      .chain(extra_apexes())
      .any(|apex| host == apex || host.strip_suffix(apex).is_some_and(|p| p.ends_with('.')))
}

fn is_challenge(v: &str) -> bool {
  v.len() == 43 && v.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn is_state(v: &str) -> bool {
  (16..=64).contains(&v.len())
    && v.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// The one URL the app may open in the browser: the console's `/desktop/authorize` page with a
/// PKCE `challenge` and a `state`, on https (plain http only on localhost in a debug build).
pub fn authorize_url(raw: &str, debug: bool) -> Result<Url, String> {
  let url = Url::parse(raw).map_err(|_| "not a url".to_string())?;
  let host = url.host_str().unwrap_or("");
  let local = debug && url.scheme() == "http" && (host == "localhost" || host == "127.0.0.1");
  if !(local || (url.scheme() == "https" && console_host(host))) {
    return Err("sign-in must open the console over https".into());
  }
  if url.path() != AUTHORIZE_PATH || url.fragment().is_some() || !url.username().is_empty() {
    return Err("not the desktop sign-in page".into());
  }
  let mut challenge = false;
  let mut state = false;
  for (k, v) in url.query_pairs() {
    match &*k {
      "challenge" if is_challenge(&v) => challenge = true,
      "state" if is_state(&v) => state = true,
      _ => return Err("unexpected sign-in parameter".into()),
    }
  }
  if challenge && state {
    Ok(url)
  } else {
    Err("sign-in parameters missing".into())
  }
}

/// Opens the sign-in page in the system browser (only the page `authorize_url` accepts).
#[tauri::command]
pub fn auth_open_browser(app: AppHandle, url: String) -> Result<(), String> {
  let url = authorize_url(&url, cfg!(debug_assertions))?;
  tauri_plugin_opener::OpenerExt::opener(&app)
    .open_url(url.as_str(), None::<&str>)
    .map_err(|e| e.to_string())
}

/// What the webview receives from the callback deep link.
#[derive(Clone, Serialize, Debug, PartialEq, Eq)]
pub struct Callback {
  pub code: String,
  pub state: String,
}

/// `{ code, state }` from `academorix://auth/callback?code=…&state=…`; anything else is `None`.
pub fn parse_callback(url: &Url) -> Option<Callback> {
  if url.scheme() != "academorix" || url.host_str() != Some("auth") || url.path() != "/callback" {
    return None;
  }
  let (mut code, mut state) = (None, None);
  for (k, v) in url.query_pairs() {
    match &*k {
      "code" if is_challenge(&v) => code = Some(v.into_owned()),
      "state" if is_state(&v) => state = Some(v.into_owned()),
      _ => return None,
    }
  }
  Some(Callback { code: code?, state: state? })
}

/// Handles one opened deep link. Returns `true` when it was the sign-in callback (the caller
/// must not also treat it as an in-app route).
pub fn handle_url(app: &AppHandle, url: &Url) -> bool {
  if url.scheme() != "academorix" || url.host_str() != Some("auth") {
    return false;
  }
  if let Some(cb) = parse_callback(url) {
    focus_main(app);
    let _ = app.emit_to(MAIN_WINDOW, "auth://code", cb);
  } else {
    log::warn!("ignored a malformed sign-in callback");
  }
  true
}

#[cfg(test)]
mod tests {
  use super::*;

  const CHALLENGE: &str = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
  const STATE: &str = "abcdefghijklmnop";

  fn u(s: &str) -> Url {
    Url::parse(s).unwrap()
  }

  #[test]
  fn callback_needs_a_well_formed_code_and_state() {
    let ok = format!("academorix://auth/callback?code={CHALLENGE}&state={STATE}");
    assert_eq!(
      parse_callback(&u(&ok)),
      Some(Callback { code: CHALLENGE.into(), state: STATE.into() })
    );
    for bad in [
      format!("academorix://auth/callback?code={CHALLENGE}"),
      format!("academorix://auth/callback?state={STATE}"),
      format!("academorix://auth/callback?code=short&state={STATE}"),
      format!("academorix://auth/callback?code={CHALLENGE}&state={STATE}&x=1"),
      format!("academorix://auth/other?code={CHALLENGE}&state={STATE}"),
      format!("academorix://athletes/callback?code={CHALLENGE}&state={STATE}"),
      format!("amx-console://auth/callback?code={CHALLENGE}&state={STATE}"),
    ] {
      assert_eq!(parse_callback(&u(&bad)), None, "{bad}");
    }
  }

  #[test]
  fn only_the_console_sign_in_page_opens_in_the_browser() {
    let ok = format!("https://console.academorix.com/desktop/authorize?challenge={CHALLENGE}&state={STATE}");
    assert!(authorize_url(&ok, false).is_ok());
    let staging = ok.replace("console.academorix.com", "staging.console.academorix.com");
    assert!(authorize_url(&staging, false).is_ok());
    let workspace = ok.replace("console.academorix.com", "elite.console.academorix.com");
    assert!(authorize_url(&workspace, false).is_ok());
    for host in ["app.academorix.com", "auth.academorix.com", "elite.academorix.com"] {
      assert!(authorize_url(&ok.replace("console.academorix.com", host), false).is_ok(), "{host}");
    }
    for bad in [
      ok.replace("console.academorix.com", "academorix.com"),
      ok.replace("console.academorix.com", "a.b.c.academorix.com.evil.example"),
      ok.replace("console.academorix.com", "evilacademorix.com"),
      ok.replace("https", "http"),
      ok.replace("console.academorix.com", "evil.example"),
      ok.replace("console.academorix.com", "console.academorix.com.evil.example"),
      ok.replace("/desktop/authorize", "/anything"),
      format!("{ok}#frag"),
      format!("{ok}&extra=1"),
      format!("https://console.academorix.com/desktop/authorize?state={STATE}"),
      "file:///etc/passwd".to_string(),
    ] {
      assert!(authorize_url(&bad, false).is_err(), "{bad}");
    }
  }

  #[test]
  fn plain_http_is_for_localhost_in_debug_builds_only() {
    let local = format!("http://localhost:3200/desktop/authorize?challenge={CHALLENGE}&state={STATE}");
    assert!(authorize_url(&local, true).is_ok());
    assert!(authorize_url(&local, false).is_err());
  }
}
