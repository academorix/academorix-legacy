//! The commands the webview may call beyond the shell's own (`shell.rs`, `native.rs`): the session
//! token, the check-in station, native "Save as", printing and "open this https link in the system
//! browser". Each is listed in `build.rs` and granted per window in `capabilities/`. Inputs are
//! validated here: the webview is our own code, but it renders content from a network, so nothing it
//! sends is trusted (paths, URLs, sizes). No business rule lives here.

use base64::{engine::general_purpose::STANDARD, Engine as _};
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use crate::keychain::{self, PIN_ACCOUNT, TOKEN_ACCOUNT};
use crate::kiosk::{self, Record, Verdict};
use crate::links;

/// Largest file `save_file` writes (the bytes cross the bridge base64-encoded).
const MAX_FILE_BYTES: usize = 50 * 1024 * 1024;
/// The window label and route of the check-in station.
pub const KIOSK_WINDOW: &str = "kiosk";
const KIOSK_PATH: &str = "/front-desk/kiosk";
/// A bearer session token is far shorter than this; anything longer is not one.
const MAX_TOKEN_LEN: usize = 2048;

// --- session token (OS keychain) ----------------------------------------------------------------

#[tauri::command]
pub fn session_token_get(app: AppHandle) -> Result<Option<String>, String> {
  keychain::get(&app, TOKEN_ACCOUNT)
}

#[tauri::command]
pub fn session_token_set(app: AppHandle, token: String) -> Result<(), String> {
  if token.is_empty() || token.len() > MAX_TOKEN_LEN {
    return Err("not a session token".into());
  }
  keychain::set(&app, TOKEN_ACCOUNT, &token)
}

#[tauri::command]
pub fn session_token_clear(app: AppHandle) -> Result<(), String> {
  keychain::clear(&app, TOKEN_ACCOUNT)
}

// --- links, files, print -------------------------------------------------------------------------

/// Whether `url` may be opened in the system browser: https only, no credentials; plain http only
/// for localhost in a debug build (the dev console).
pub fn external_url_allowed(url: &Url, debug: bool) -> bool {
  let local_debug = debug
    && url.scheme() == "http"
    && matches!(url.host_str(), Some("localhost") | Some("127.0.0.1"));
  (url.scheme() == "https" || local_debug) && url.username().is_empty() && url.password().is_none()
}

/// Open an https link in the system browser (sign-in, help pages). Nothing else: no `file:`, no
/// custom schemes, no credentials in the URL.
#[tauri::command]
pub fn open_external(app: AppHandle, url: String) -> Result<(), String> {
  let parsed = Url::parse(&url).map_err(|_| "not a URL".to_string())?;
  if !external_url_allowed(&parsed, cfg!(debug_assertions)) {
    return Err("only https links open outside the app".into());
  }
  app
    .opener()
    .open_url(parsed.as_str(), None::<&str>)
    .map_err(|e| format!("couldn't open the browser: {e}"))
}

/// A file name that is safe to offer in a save dialog: no separators or reserved characters.
pub fn clean_filename(raw: &str) -> String {
  let name: String = raw
    .chars()
    .filter(|c| !matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') && !c.is_control())
    .take(120)
    .collect();
  if name.trim().is_empty() {
    "file".to_string()
  } else {
    name
  }
}

/// "Save as": the member picks where; we write exactly that one file. `Ok(false)` = cancelled.
#[tauri::command]
pub async fn save_file(app: AppHandle, filename: String, data_base64: String) -> Result<bool, String> {
  if data_base64.len() > MAX_FILE_BYTES * 4 / 3 + 8 {
    return Err("file too large".into());
  }
  let bytes = STANDARD
    .decode(data_base64.as_bytes())
    .map_err(|_| "file data is not valid".to_string())?;
  if bytes.len() > MAX_FILE_BYTES {
    return Err("file too large".into());
  }
  let picked = app
    .dialog()
    .file()
    .set_file_name(clean_filename(&filename))
    .blocking_save_file();
  let Some(path) = picked else { return Ok(false) };
  let path = path.into_path().map_err(|e| format!("not a file path: {e}"))?;
  std::fs::write(&path, bytes).map_err(|e| format!("couldn't write the file: {e}"))?;
  Ok(true)
}

/// The native print dialog of the calling window (it offers "Save as PDF" on every OS).
#[tauri::command]
pub fn print_page(window: tauri::WebviewWindow) -> Result<(), String> {
  window.print().map_err(|e| format!("couldn't print: {e}"))
}

// --- the check-in station ------------------------------------------------------------------------

/// Whether the station window may show `url`: the app's own origin, the station route only.
pub fn kiosk_allows(url: &Url) -> bool {
  links::is_app_origin(url) && url.path().trim_end_matches('/') == KIOSK_PATH
}

/// The station: a second, full-screen window on the same session. Opening it again focuses it.
#[tauri::command]
pub async fn open_kiosk_window(app: AppHandle) -> Result<(), String> {
  if let Some(w) = app.get_webview_window(KIOSK_WINDOW) {
    let _ = w.set_focus();
    return Ok(());
  }
  WebviewWindowBuilder::new(&app, KIOSK_WINDOW, WebviewUrl::App(KIOSK_PATH.trim_start_matches('/').into()))
    .title("Academorix — check-in")
    .fullscreen(true)
    // The station can show one page: any other navigation (a link in rendered content) is refused.
    .on_navigation(kiosk_allows)
    .build()
    .map(|_| ())
    .map_err(|e| format!("couldn't open the station: {e}"))
}

#[tauri::command]
pub fn close_kiosk_window(app: AppHandle) -> Result<(), String> {
  if let Some(w) = app.get_webview_window(KIOSK_WINDOW) {
    w.close().map_err(|e| e.to_string())?;
  }
  Ok(())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PinStatus {
  /// A PIN is set on this computer.
  set: bool,
  /// Seconds the keypad is closed (0 = open).
  retry_after: u64,
}

fn read_pin(app: &AppHandle) -> Result<Option<Record>, String> {
  match keychain::get(app, PIN_ACCOUNT)? {
    None => Ok(None),
    // A damaged record is as good as none: the station asks for a new PIN.
    Some(raw) => Ok(serde_json::from_str(&raw).ok()),
  }
}

fn write_pin(app: &AppHandle, record: &Record) -> Result<(), String> {
  let raw = serde_json::to_string(record).map_err(|e| e.to_string())?;
  keychain::set(app, PIN_ACCOUNT, &raw)
}

#[tauri::command]
pub fn kiosk_pin_status(app: AppHandle) -> Result<PinStatus, String> {
  Ok(match read_pin(&app)? {
    Some(r) => PinStatus { set: true, retry_after: kiosk::retry_after(&r, kiosk::now_secs()) },
    None => PinStatus { set: false, retry_after: 0 },
  })
}

/// Set the station PIN. Replacing one needs the old PIN, so a passer-by at an unlocked station
/// cannot swap the lock; the way round a forgotten PIN is signing in again, which clears it.
#[tauri::command]
pub fn kiosk_pin_set(app: AppHandle, pin: String, current: Option<String>) -> Result<(), String> {
  if let Some(existing) = read_pin(&app)? {
    let (verdict, next) = kiosk::verify(&existing, current.as_deref().unwrap_or(""), kiosk::now_secs());
    write_pin(&app, &next)?;
    if !verdict.ok {
      return Err("current PIN is wrong".into());
    }
  }
  write_pin(&app, &kiosk::create(&pin)?)
}

#[tauri::command]
pub fn kiosk_pin_verify(app: AppHandle, pin: String) -> Result<Verdict, String> {
  let Some(record) = read_pin(&app)? else {
    return Ok(Verdict { ok: true, retry_after: 0 });
  };
  let (verdict, next) = kiosk::verify(&record, &pin, kiosk::now_secs());
  if next != record {
    write_pin(&app, &next)?;
  }
  Ok(verdict)
}

/// Forget the PIN (sign-out, or a fresh password sign-in).
#[tauri::command]
pub fn kiosk_pin_clear(app: AppHandle) -> Result<(), String> {
  keychain::clear(&app, PIN_ACCOUNT)
}

#[cfg(test)]
mod tests {
  use super::*;

  fn url(s: &str) -> Url {
    Url::parse(s).unwrap()
  }

  #[test]
  fn only_https_opens_outside_the_app() {
    assert!(external_url_allowed(&url("https://console.academorix.com/desktop/sign-in?x=1"), false));
    assert!(!external_url_allowed(&url("http://console.academorix.com/"), false));
    assert!(!external_url_allowed(&url("file:///etc/passwd"), false));
    assert!(!external_url_allowed(&url("academorix://athletes/1"), false));
    assert!(!external_url_allowed(&url("https://user:pw@example.com/"), false));
    assert!(!external_url_allowed(&url("http://localhost:3200/"), false));
    assert!(external_url_allowed(&url("http://localhost:3200/"), true));
    assert!(!external_url_allowed(&url("http://evil.example/"), true));
  }

  #[test]
  fn file_names_lose_separators_and_reserved_characters() {
    assert_eq!(clean_filename("athletes 2026.csv"), "athletes 2026.csv");
    assert_eq!(clean_filename("../../etc/passwd"), "....etcpasswd");
    assert_eq!(clean_filename("a:b*c?.pdf"), "abc.pdf");
    assert_eq!(clean_filename("   "), "file");
    assert_eq!(clean_filename(&"x".repeat(300)).len(), 120);
  }

  #[test]
  fn the_station_window_shows_its_own_page_only() {
    assert!(kiosk_allows(&url("tauri://localhost/front-desk/kiosk")));
    assert!(kiosk_allows(&url("http://tauri.localhost/front-desk/kiosk/")));
    assert!(kiosk_allows(&url("http://localhost:3200/front-desk/kiosk")));
    assert!(!kiosk_allows(&url("tauri://localhost/front-desk")));
    assert!(!kiosk_allows(&url("tauri://localhost/athletes")));
    assert!(!kiosk_allows(&url("https://console.academorix.com/front-desk/kiosk")));
    assert!(!kiosk_allows(&url("https://evil.example/front-desk/kiosk")));
  }
}
