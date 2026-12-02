//! Desktop sign-in (backlog 3D.4, ADR 0013).
//!
//! * The session is a bearer session token in the OS keychain (macOS Keychain, Windows
//!   Credential Manager, Linux Secret Service), never a cookie or `localStorage` in the webview.
//! * Sign-in happens in the SYSTEM browser (a passkey needs a web origin the window does not
//!   have; a provider's page or an emailed link finishes in the browser) and returns by the
//!   deep link `academorix://auth/callback?code=…&state=…` (the staging app's own scheme is
//!   `academorix-staging://`: each app takes only its own, `links::app_scheme`).
//! * The shell, not the page, decides which site opens: this build's console
//!   (`console_origin`), at `/desktop/authorize?state=…&code_challenge=…&code_challenge_method=S256`.
//!   The page supplies only the `state` and the PKCE challenge it made.
//! * The link carries a one-time code, never a token. The code is useless without the PKCE
//!   verifier (kept in the webview's memory) and the `state`, so another program registered for
//!   the same scheme gains nothing. The shell remembers the `state` it opened the browser with
//!   and drops any callback that does not carry it (once, within `PENDING_TTL`); the page checks
//!   it again before the exchange.
//! * The token is handed to the webview's JavaScript (it sends it as the API bearer), so the
//!   defences are the app's CSP, bundled-only assets, and per-command capabilities
//!   (`build.rs` → `capabilities/default.json`): only the `main` window may call these commands.
//! * Nothing here logs a code, a state, a challenge or a token.
use std::sync::Mutex;
use std::time::{Duration, Instant};

use keyring::Entry;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use url::Url;

use crate::links;
use crate::shell::{focus_main, MAIN_WINDOW};

const SERVICE: &str = "app.academorix.console";
const ACCOUNT: &str = "session-token";
/// A value-free marker next to the token: "this session is to be ended on the server". Set
/// before a sign-out is tried and removed once the server answered, so a sign-out cut short
/// (offline, the app quit mid-way) is finished at the next launch. It lives in the keychain with
/// the token, not in the webview's storage, so clearing site data cannot lose it.
const ENDING_ACCOUNT: &str = "session-ending";
/// A Better Auth session token is ~64 characters; anything near this is not one.
const MAX_TOKEN_LEN: usize = 4096;
/// The page of the console that signs in and hands the result back.
const AUTHORIZE_PATH: &str = "/desktop/authorize";
/// How long the shell waits for the browser to come back with the `state` it sent.
const PENDING_TTL: Duration = Duration::from_secs(10 * 60);
/// The web console each channel signs in on (`apps/academorix/console/src/functions/return-origin.ts`).
const PRODUCTION_CONSOLE: &str = "https://console.academorix.com";
const STAGING_CONSOLE: &str = "https://staging.console.academorix.com";
/// `tauri dev`: the console's own dev server.
const LOCAL_CONSOLE: &str = "http://localhost:3200";
/// Hosts the console is served from; a workspace host is `<slug>.<apex>`. A build for another
/// domain sets `ACADEMORIX_CONSOLE_APEXES` (comma separated) at compile time.
/// `console.` is the production console (owner 25 Nov; the retired `app.` 301s to it); staging keeps
/// its hosts (ADR 0014 §3).
const DEFAULT_APEXES: [&str; 2] = ["console.academorix.com", "staging.console.academorix.com"];
/// Production hosts are one label under this domain: `console.`, `auth.`, `<slug>.` (ADR 0014 §1–2).
const TENANT_APEX: &str = "academorix.com";

/// The token for this run: read once from the keychain, so the OS isn't asked on every request,
/// and the only copy when the keychain can't be written (no Secret Service on a headless Linux).
#[derive(Default)]
pub struct SessionCache(Mutex<Option<String>>);

/// This run's copy of the marker (the only copy when the keychain can't be written).
#[derive(Default)]
pub struct EndingMark(Mutex<bool>);

fn ending_entry() -> Result<Entry, String> {
  Entry::new(SERVICE, ENDING_ACCOUNT).map_err(|e| e.to_string())
}

/// What the keychain's answer for the marker means: present, absent, or (unreadable) unknown.
fn marked(read: Result<String, keyring::Error>) -> Option<bool> {
  match read {
    Ok(_) => Some(true),
    Err(keyring::Error::NoEntry) => Some(false),
    Err(_) => None,
  }
}

/// Marks (or unmarks) the stored session as "to be ended".
#[tauri::command]
pub fn auth_set_ending(mark: State<'_, EndingMark>, on: bool) -> Result<(), String> {
  *mark.0.lock().map_err(|_| "sign-out mark poisoned".to_string())? = on;
  let entry = ending_entry()?;
  let done = if on { entry.set_password("1") } else { entry.delete_credential() };
  match done {
    Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
    Err(e) => {
      // Kept for this run; the page still treats itself as signed out.
      log::warn!("keychain unavailable, the sign-out mark is kept in memory only: {e}");
      Ok(())
    }
  }
}

/// Whether a session in the keychain is waiting to be ended. A keychain that can't be read
/// answers this run's copy.
#[tauri::command]
pub fn auth_is_ending(mark: State<'_, EndingMark>) -> Result<bool, String> {
  let held = *mark.0.lock().map_err(|_| "sign-out mark poisoned".to_string())?;
  Ok(held || marked(ending_entry()?.get_password()).unwrap_or(false))
}

fn entry() -> Result<Entry, String> {
  Entry::new(SERVICE, ACCOUNT).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn auth_get_token(cache: State<'_, SessionCache>) -> Result<Option<String>, String> {
  current_token(&cache)
}

/// The session token (this run's copy, else the keychain's), for the shell's own use too
/// (`live.rs` puts it on the live streams' handshake itself).
pub fn current_token(cache: &SessionCache) -> Result<Option<String>, String> {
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
pub fn auth_clear_token(
  cache: State<'_, SessionCache>,
  mark: State<'_, EndingMark>,
) -> Result<(), String> {
  *cache.0.lock().map_err(|_| "session cache poisoned".to_string())? = None;
  match entry()?.delete_credential() {
    Ok(()) | Err(keyring::Error::NoEntry) => {}
    Err(e) => return Err(e.to_string()),
  }
  // No token, nothing left to end: the marker goes with it.
  *mark.0.lock().map_err(|_| "sign-out mark poisoned".to_string())? = false;
  match ending_entry()?.delete_credential() {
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

/// The sign-in attempt the shell opened the browser for: its `state`, and when.
struct Pending {
  state: String,
  started: Instant,
}

/// At most one attempt at a time; a new one replaces the old.
#[derive(Default)]
pub struct PendingSignIn(Mutex<Option<Pending>>);

/// Equality without an early exit on the first different byte.
fn same(a: &str, b: &str) -> bool {
  a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// Whether `state` is the pending attempt's, still in time. A match ends the attempt (a
/// callback is accepted once); anything else leaves it waiting for the real one.
fn take_pending(pending: &mut Option<Pending>, state: &str, now: Instant) -> bool {
  let ok = pending
    .as_ref()
    .is_some_and(|p| same(&p.state, state) && now.duration_since(p.started) <= PENDING_TTL);
  if ok {
    *pending = None;
  } else if pending.as_ref().is_some_and(|p| now.duration_since(p.started) > PENDING_TTL) {
    *pending = None;
  }
  ok
}

/// The web console this build signs in on. Never from the page: the channel is the bundle
/// identifier (`app.academorix.console` / `….staging`), a debug build uses the dev server, and
/// a build for another domain sets `ACADEMORIX_CONSOLE_ORIGIN` at compile time.
pub fn console_origin(identifier: &str, debug: bool) -> &'static str {
  if let Some(origin) = option_env!("ACADEMORIX_CONSOLE_ORIGIN").map(str::trim).filter(|o| !o.is_empty()) {
    return origin;
  }
  if debug {
    LOCAL_CONSOLE
  } else if identifier.ends_with(".staging") {
    STAGING_CONSOLE
  } else {
    PRODUCTION_CONSOLE
  }
}

/// The one URL the app may open in the browser: `origin`'s `/desktop/authorize` page with the
/// page's `state` and PKCE challenge, on https (plain http only on localhost in a debug build).
pub fn authorize_url(origin: &str, state: &str, challenge: &str, debug: bool) -> Result<Url, String> {
  if !is_state(state) || !is_challenge(challenge) {
    return Err("sign-in parameters are not valid".into());
  }
  let mut url = Url::parse(origin).map_err(|_| "not a url".to_string())?;
  let host = url.host_str().unwrap_or("");
  let local = debug && url.scheme() == "http" && (host == "localhost" || host == "127.0.0.1");
  if !(local || (url.scheme() == "https" && console_host(host))) {
    return Err("sign-in must open the console over https".into());
  }
  if !(url.path() == "/" || url.path().is_empty())
    || url.query().is_some()
    || url.fragment().is_some()
    || !url.username().is_empty()
    || url.password().is_some()
  {
    return Err("not a console origin".into());
  }
  url.set_path(AUTHORIZE_PATH);
  url
    .query_pairs_mut()
    .append_pair("state", state)
    .append_pair("code_challenge", challenge)
    .append_pair("code_challenge_method", "S256");
  Ok(url)
}

/// Opens this build's sign-in page in the system browser and remembers the `state`, so only
/// the callback of this attempt is let through.
#[tauri::command]
pub fn auth_open_browser(
  app: AppHandle,
  pending: State<'_, PendingSignIn>,
  state: String,
  code_challenge: String,
) -> Result<(), String> {
  let debug = cfg!(debug_assertions);
  let origin = console_origin(&app.config().identifier, debug);
  let url = authorize_url(origin, &state, &code_challenge, debug)?;
  *pending.0.lock().map_err(|_| "sign-in state poisoned".to_string())? =
    Some(Pending { state, started: Instant::now() });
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

/// `{ code, state }` from `<scheme>://auth/callback?code=…&state=…`, where `scheme` is this
/// app's own (`academorix`, or `academorix-staging` for the staging app). Exactly one
/// well-formed `code` and one `state`; any other parameter is ignored and never passed on;
/// anything else, the other channel's scheme included, is `None`.
pub fn parse_callback(url: &Url, scheme: &str) -> Option<Callback> {
  if url.scheme() != scheme
    || url.host_str() != Some("auth")
    || url.path() != "/callback"
    || url.fragment().is_some()
    || !url.username().is_empty()
    || url.password().is_some()
    || url.port().is_some()
  {
    return None;
  }
  let (mut code, mut state) = (None, None);
  for (k, v) in url.query_pairs() {
    match &*k {
      "code" if code.is_none() && is_challenge(&v) => code = Some(v.into_owned()),
      "state" if state.is_none() && is_state(&v) => state = Some(v.into_owned()),
      // A second or malformed `code` / `state` is not ours.
      "code" | "state" => return None,
      _ => {}
    }
  }
  Some(Callback { code: code?, state: state? })
}

/// Handles one opened deep link. Returns `true` when it was addressed to the sign-in callback
/// (the caller must not also treat it as an in-app route). The code reaches the window only
/// when the link carries the `state` of the attempt this shell started.
pub fn handle_url(app: &AppHandle, url: &Url) -> bool {
  let scheme = links::app_scheme();
  if url.scheme() != scheme || url.host_str() != Some("auth") {
    return false;
  }
  let Some(cb) = parse_callback(url, scheme) else {
    log::warn!("ignored a malformed sign-in callback");
    return true;
  };
  let expected = app
    .try_state::<PendingSignIn>()
    .and_then(|p| p.0.lock().ok().map(|mut held| take_pending(&mut held, &cb.state, Instant::now())))
    .unwrap_or(false);
  if expected {
    focus_main(app);
    let _ = app.emit_to(MAIN_WINDOW, "auth://code", cb);
  } else {
    log::warn!("ignored a sign-in callback this app did not ask for");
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
    let want = Some(Callback { code: CHALLENGE.into(), state: STATE.into() });
    assert_eq!(parse_callback(&u(&ok), "academorix"), want);
    for bad in [
      format!("academorix://auth/callback?code={CHALLENGE}"),
      format!("academorix://auth/callback?state={STATE}"),
      "academorix://auth/callback".to_string(),
      format!("academorix://auth/callback?code=short&state={STATE}"),
      format!("academorix://auth/callback?code={CHALLENGE}&state=short"),
      format!("academorix://auth/callback?code={CHALLENGE}%0A&state={STATE}"),
      format!("academorix://auth/callback?code={CHALLENGE}&state={STATE}%20"),
      format!("academorix://auth/callback?code={CHALLENGE}&state={STATE}&state={STATE}"),
      format!("academorix://auth/callback?code={CHALLENGE}&code={CHALLENGE}&state={STATE}"),
      format!("academorix://auth/callback?code={CHALLENGE}&state={STATE}#frag"),
      format!("academorix://auth/other?code={CHALLENGE}&state={STATE}"),
      format!("academorix://auth/callback/x?code={CHALLENGE}&state={STATE}"),
      format!("academorix://user@auth/callback?code={CHALLENGE}&state={STATE}"),
      format!("academorix://auth:99/callback?code={CHALLENGE}&state={STATE}"),
      format!("academorix://athletes/callback?code={CHALLENGE}&state={STATE}"),
      format!("amx-console://auth/callback?code={CHALLENGE}&state={STATE}"),
      format!("https://auth/callback?code={CHALLENGE}&state={STATE}"),
    ] {
      assert_eq!(parse_callback(&u(&bad), "academorix"), None, "{bad}");
    }
  }

  #[test]
  fn each_app_takes_only_its_own_scheme_s_callback() {
    let production = format!("academorix://auth/callback?code={CHALLENGE}&state={STATE}");
    let staging = format!("academorix-staging://auth/callback?code={CHALLENGE}&state={STATE}");
    let want = Some(Callback { code: CHALLENGE.into(), state: STATE.into() });
    assert_eq!(parse_callback(&u(&production), links::PRODUCTION_SCHEME), want);
    assert_eq!(parse_callback(&u(&staging), links::STAGING_SCHEME), want);
    assert_eq!(parse_callback(&u(&staging), links::PRODUCTION_SCHEME), None);
    assert_eq!(parse_callback(&u(&production), links::STAGING_SCHEME), None);
  }

  #[test]
  fn the_sign_out_mark_reads_present_absent_or_unknown() {
    assert_eq!(marked(Ok("1".into())), Some(true));
    assert_eq!(marked(Err(keyring::Error::NoEntry)), Some(false));
    assert_eq!(marked(Err(keyring::Error::TooLong("x".into(), 1))), None);
  }

  #[test]
  fn a_callback_nobody_asked_for_is_dropped() {
    // No sign-in was started (or it already finished): a well-formed callback is not accepted.
    let mut pending: Option<Pending> = None;
    assert!(!take_pending(&mut pending, STATE, Instant::now()));
    assert!(pending.is_none());
  }

  #[test]
  fn unexpected_callback_parameters_are_ignored_and_never_passed_on() {
    let extra = format!(
      "academorix://auth/callback?token=abc&code={CHALLENGE}&next=https%3A%2F%2Fevil.example&state={STATE}&x=1"
    );
    assert_eq!(
      parse_callback(&u(&extra), "academorix"),
      Some(Callback { code: CHALLENGE.into(), state: STATE.into() })
    );
  }

  #[test]
  fn only_the_state_this_shell_sent_is_accepted_and_only_once() {
    let now = Instant::now();
    let fresh = || Some(Pending { state: STATE.into(), started: now });

    // Nothing pending: nothing is accepted.
    let mut none = None;
    assert!(!take_pending(&mut none, STATE, now));

    // A wrong state is refused and the attempt keeps waiting for the real callback.
    let mut pending = fresh();
    assert!(!take_pending(&mut pending, "ponmlkjihgfedcba", now));
    assert!(!take_pending(&mut pending, "abcdefghijklmno", now));
    assert!(!take_pending(&mut pending, "abcdefghijklmnopq", now));
    assert!(pending.is_some());

    // The right one is accepted once.
    assert!(take_pending(&mut pending, STATE, now + Duration::from_secs(30)));
    assert!(pending.is_none());
    assert!(!take_pending(&mut pending, STATE, now + Duration::from_secs(31)));

    // Too late: refused, and the attempt is over.
    let mut late = fresh();
    assert!(!take_pending(&mut late, STATE, now + PENDING_TTL + Duration::from_secs(1)));
    assert!(late.is_none());
  }

  #[test]
  fn same_compares_whole_strings() {
    assert!(same("abc", "abc"));
    assert!(!same("abc", "abd"));
    assert!(!same("abc", "ab"));
    assert!(!same("", "a"));
    assert!(same("", ""));
  }

  #[test]
  fn each_channel_signs_in_on_its_own_console() {
    if option_env!("ACADEMORIX_CONSOLE_ORIGIN").is_some() {
      return;
    }
    assert_eq!(console_origin("app.academorix.console", false), PRODUCTION_CONSOLE);
    assert_eq!(console_origin("app.academorix.console.staging", false), STAGING_CONSOLE);
    assert_eq!(console_origin("app.academorix.console", true), LOCAL_CONSOLE);
    for origin in [PRODUCTION_CONSOLE, STAGING_CONSOLE] {
      assert!(authorize_url(origin, STATE, CHALLENGE, false).is_ok(), "{origin}");
    }
  }

  #[test]
  fn the_browser_opens_only_the_console_sign_in_page() {
    let url = authorize_url("https://console.academorix.com", STATE, CHALLENGE, false).unwrap();
    assert_eq!(
      url.as_str(),
      format!(
        "https://console.academorix.com/desktop/authorize?state={STATE}&code_challenge={CHALLENGE}&code_challenge_method=S256"
      )
    );
    for host in [
      "console.academorix.com",
      "staging.console.academorix.com",
      "elite.console.academorix.com",
      "auth.academorix.com",
      "elite.academorix.com",
    ] {
      assert!(authorize_url(&format!("https://{host}"), STATE, CHALLENGE, false).is_ok(), "{host}");
    }
    for bad in [
      "https://academorix.com",
      "https://a.b.c.academorix.com.evil.example",
      "https://evilacademorix.com",
      "http://console.academorix.com",
      "https://evil.example",
      "https://console.academorix.com.evil.example",
      "https://console.academorix.com/anything",
      "https://console.academorix.com/?x=1",
      "https://console.academorix.com/#frag",
      "https://user@console.academorix.com",
      "https://user:pw@console.academorix.com",
      "file:///etc/passwd",
      "academorix://auth/callback",
      "not a url",
    ] {
      assert!(authorize_url(bad, STATE, CHALLENGE, false).is_err(), "{bad}");
    }
  }

  #[test]
  fn the_page_supplies_only_a_well_formed_state_and_challenge() {
    let origin = "https://console.academorix.com";
    for (state, challenge) in [
      ("short", CHALLENGE),
      (STATE, "short"),
      ("abcdefghijklmnop&next=https://evil.example", CHALLENGE),
      (STATE, "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-c&"),
      ("abcdefghijklmnop#", CHALLENGE),
      ("", ""),
    ] {
      assert!(authorize_url(origin, state, challenge, false).is_err(), "{state} {challenge}");
    }
  }

  #[test]
  fn plain_http_is_for_localhost_in_debug_builds_only() {
    assert!(authorize_url(LOCAL_CONSOLE, STATE, CHALLENGE, true).is_ok());
    assert!(authorize_url(LOCAL_CONSOLE, STATE, CHALLENGE, false).is_err());
    assert!(authorize_url("http://console.academorix.com", STATE, CHALLENGE, true).is_err());
  }
}
