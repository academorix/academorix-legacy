//! The commands the webview may call. Each is listed in `build.rs` and granted per window in
//! `capabilities/`. Inputs are validated here: the webview is our own code, but it renders
//! content from a network, so nothing it sends is trusted (paths, URLs, sizes).

use std::sync::Mutex;

use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::Serialize;
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_updater::UpdaterExt;

use crate::keychain;

/// Deep links that arrived before the console was listening (cold start from a link).
#[derive(Default)]
pub struct PendingLinks {
  inner: Mutex<LinkState>,
}

#[derive(Default)]
struct LinkState {
  ready: bool,
  links: Vec<String>,
}

impl PendingLinks {
  /// True when the console is listening and the link should be emitted now.
  pub fn offer(&self, url: &str) -> bool {
    let mut s = self.inner.lock().expect("deep link state");
    if s.ready {
      return true;
    }
    s.links.push(url.to_string());
    false
  }
}

/// Largest file `save_file` writes (the bytes cross the bridge base64-encoded).
const MAX_FILE_BYTES: usize = 50 * 1024 * 1024;

#[tauri::command]
pub fn app_version(app: AppHandle) -> String {
  app.package_info().version.to_string()
}

#[tauri::command]
pub fn session_token_get() -> Result<Option<String>, String> {
  keychain::get()
}

#[tauri::command]
pub fn session_token_set(token: String) -> Result<(), String> {
  keychain::set(&token)
}

#[tauri::command]
pub fn session_token_clear() -> Result<(), String> {
  keychain::clear()
}

/// The console asks for its queued links once it listens; from then on links are emitted live.
#[tauri::command]
pub fn take_pending_deep_links(state: State<'_, PendingLinks>) -> Vec<String> {
  let mut s = state.inner.lock().expect("deep link state");
  s.ready = true;
  std::mem::take(&mut s.links)
}

/// Open an https link in the system browser (sign-in, help pages). Nothing else: no `file:`,
/// no custom schemes, no credentials in the URL. Plain http only for localhost in a debug build.
#[tauri::command]
pub fn open_external(app: AppHandle, url: String) -> Result<(), String> {
  let parsed = url::Url::parse(&url).map_err(|_| "not a URL".to_string())?;
  let local_debug = cfg!(debug_assertions)
    && parsed.scheme() == "http"
    && matches!(parsed.host_str(), Some("localhost") | Some("127.0.0.1"));
  if parsed.scheme() != "https" && !local_debug {
    return Err("only https links open outside the app".into());
  }
  if !parsed.username().is_empty() || parsed.password().is_some() {
    return Err("links with credentials are refused".into());
  }
  app
    .opener()
    .open_url(parsed.as_str(), None::<&str>)
    .map_err(|e| format!("couldn't open the browser: {e}"))
}

/// "Save as": the member picks where; we write exactly that one file. `Ok(false)` = cancelled.
#[tauri::command]
pub async fn save_file(app: AppHandle, filename: String, data_base64: String) -> Result<bool, String> {
  let name: String = filename
    .chars()
    .filter(|c| !matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') && !c.is_control())
    .take(120)
    .collect();
  let name = if name.trim().is_empty() { "file".to_string() } else { name };
  if data_base64.len() > MAX_FILE_BYTES * 4 / 3 + 8 {
    return Err("file too large".into());
  }
  let bytes = STANDARD.decode(data_base64.as_bytes()).map_err(|_| "file data is not valid".to_string())?;
  if bytes.len() > MAX_FILE_BYTES {
    return Err("file too large".into());
  }
  let picked = app.dialog().file().set_file_name(&name).blocking_save_file();
  let Some(path) = picked else { return Ok(false) };
  let path = path.into_path().map_err(|e| format!("not a file path: {e}"))?;
  std::fs::write(&path, bytes).map_err(|e| format!("couldn't write the file: {e}"))?;
  Ok(true)
}

/// The native print dialog (it offers "Save as PDF" on every OS).
#[tauri::command]
pub fn print_page(app: AppHandle) -> Result<(), String> {
  let w = app.get_webview_window("main").ok_or("no window to print")?;
  w.print().map_err(|e| format!("couldn't print: {e}"))
}

/// The dock / launcher badge and the tray tooltip: how many approvals are waiting. A number only.
#[tauri::command]
pub fn set_pending_badge(app: AppHandle, count: u32) -> Result<(), String> {
  if let Some(w) = app.get_webview_window("main") {
    // Windows has no count badge: the call is refused there and the tooltip carries the number.
    let _ = w.set_badge_count(if count == 0 { None } else { Some(count.min(99) as i64) });
  }
  if let Some(tray) = app.tray_by_id("main") {
    let tip = if count == 0 { "Academorix".to_string() } else { format!("Academorix — {count} waiting") };
    let _ = tray.set_tooltip(Some(tip));
  }
  Ok(())
}

/// A native notification. The console sends counts and kinds ("3 approvals waiting"), never a
/// child's name or any detail (AGENTS.md PII table); length is bounded here regardless.
#[tauri::command]
pub fn notify_pending(app: AppHandle, title: String, body: String) -> Result<(), String> {
  let clip = |s: String, n: usize| s.chars().filter(|c| !c.is_control()).take(n).collect::<String>();
  app
    .notification()
    .builder()
    .title(clip(title, 80))
    .body(clip(body, 160))
    .show()
    .map_err(|e| format!("couldn't notify: {e}"))
}

/// The check-in station: a second, full-screen window on the same session.
#[tauri::command]
pub async fn open_kiosk_window(app: AppHandle) -> Result<(), String> {
  if let Some(w) = app.get_webview_window("kiosk") {
    let _ = w.set_focus();
    return Ok(());
  }
  WebviewWindowBuilder::new(&app, "kiosk", WebviewUrl::App("front-desk/kiosk".into()))
    .title("Academorix — check-in")
    .fullscreen(true)
    .build()
    .map(|_| ())
    .map_err(|e| format!("couldn't open the station: {e}"))
}

#[tauri::command]
pub fn close_kiosk_window(app: AppHandle) -> Result<(), String> {
  if let Some(w) = app.get_webview_window("kiosk") {
    w.close().map_err(|e| e.to_string())?;
  }
  Ok(())
}

#[derive(Serialize)]
pub struct UpdateInfo {
  pub version: String,
}

/// Where this build looks for updates (`latest.json`) and the key it verifies them with: both
/// are set by CI at build time (see `.github/workflows/desktop.yml`); a local build has neither.
pub const UPDATE_ENDPOINT: Option<&str> = option_env!("ACADEMORIX_UPDATE_ENDPOINT");
pub const UPDATER_PUBKEY: Option<&str> = option_env!("ACADEMORIX_UPDATER_PUBKEY");

pub fn updates_configured() -> bool {
  matches!((UPDATE_ENDPOINT, UPDATER_PUBKEY), (Some(e), Some(k)) if !e.trim().is_empty() && !k.trim().is_empty())
}

fn updater(app: &AppHandle) -> Result<tauri_plugin_updater::Updater, String> {
  if !updates_configured() {
    return Err("updates aren't set up in this build".into());
  }
  let endpoint = url::Url::parse(UPDATE_ENDPOINT.unwrap_or_default().trim()).map_err(|e| e.to_string())?;
  app
    .updater_builder()
    .endpoints(vec![endpoint])
    .map_err(|e| e.to_string())?
    .build()
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn check_for_update(app: AppHandle) -> Result<Option<UpdateInfo>, String> {
  let update = updater(&app)?.check().await.map_err(|e| format!("couldn't check for updates: {e}"))?;
  Ok(update.map(|u| UpdateInfo { version: u.version }))
}

#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<(), String> {
  let Some(update) = updater(&app)?.check().await.map_err(|e| format!("couldn't check for updates: {e}"))? else {
    return Ok(());
  };
  update
    .download_and_install(|_, _| {}, || {})
    .await
    .map_err(|e| format!("the update failed: {e}"))?;
  app.restart();
}
