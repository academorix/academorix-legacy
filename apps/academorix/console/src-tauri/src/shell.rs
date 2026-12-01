//! Desktop shell state shared by the plugins and the webview: links waiting for the SPA, and
//! the staged update.
//!
//! The webview never touches the updater or deep-link plugins directly (their JS permissions
//! are not granted). Rust owns them and talks to the SPA through two events and two commands:
//!
//! * `desktop:navigate` (payload: an in-app path) — a deep link / console link to open.
//! * `desktop:update-ready` (payload: the version) — an update is downloaded-ready to install.
//! * `desktop_ready` — the SPA is listening; returns what arrived before it was (cold start).
//! * `install_update` — the user chose "Restart to update".
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State, Url, Window};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::links;

pub const MAIN_WINDOW: &str = "main";
/// macOS: the console's own header sits level with the window buttons (an overlay title bar).
/// One switch: `false` gives the standard title bar back, and the page leaves no inset
/// (`window.__ACADEMORIX_TITLEBAR__` is not set, so `html[data-titlebar]` never matches).
pub const OVERLAY_TITLE_BAR: bool = cfg!(target_os = "macos");
/// The token that marks a request as coming from the desktop app; the server labels such a
/// sign-in "Academorix desktop app" (`services/platform/identity/accounts/src/modules/sign_in/services/sign-in-alert.service.ts`). It carries
/// the app's own version and nothing about the device or the person.
pub const USER_AGENT_TOKEN: &str = "AcademorixDesktop";

/// The webview's user agent: the platform's usual shape (the server reads the OS from it), with
/// the browser part replaced by the app's token. No device id, no OS build.
pub fn user_agent(os: &str, version: &str) -> String {
  let platform = match os {
    "macos" => "Macintosh; Intel Mac OS X 10_15_7",
    "windows" => "Windows NT 10.0; Win64; x64",
    _ => "X11; Linux x86_64",
  };
  format!("Mozilla/5.0 ({platform}) AppleWebKit/605.1.15 (KHTML, like Gecko) {USER_AGENT_TOKEN}/{version}")
}

/// Runs before any page script of a window with the overlay title bar.
pub const TITLE_BAR_FLAG: &str = "window.__ACADEMORIX_TITLEBAR__ = 'overlay';";
const EVENT_FULLSCREEN: &str = "desktop:fullscreen";
const EVENT_NAVIGATE: &str = "desktop:navigate";
const EVENT_UPDATE: &str = "desktop:update-ready";
const FIRST_CHECK_DELAY: Duration = Duration::from_secs(20);
const CHECK_EVERY: Duration = Duration::from_secs(6 * 60 * 60);

#[derive(Default)]
struct Inner {
  /// The SPA called `desktop_ready`: events reach it now.
  ready: bool,
  /// Paths that arrived before the SPA was listening (cold-start deep link).
  pending: Vec<String>,
  update: Option<Update>,
}

#[derive(Default)]
pub struct Shell(Mutex<Inner>);

impl Shell {
  fn lock(&self) -> MutexGuard<'_, Inner> {
    self.0.lock().unwrap_or_else(|e| e.into_inner())
  }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadyState {
  navigate: Vec<String>,
  update: Option<String>,
}

/// Bring the console window to the front (restore from minimised / hidden).
pub fn focus_main(app: &AppHandle) {
  if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
  }
}

/// Open an in-app path in the console window: now if the SPA is listening, else when it is.
pub fn open_path(app: &AppHandle, path: String) {
  focus_main(app);
  let shell = app.state::<Shell>();
  let mut inner = shell.lock();
  if inner.ready {
    drop(inner);
    let _ = app.emit_to(MAIN_WINDOW, EVENT_NAVIGATE, path);
  } else if inner.pending.last() != Some(&path) {
    inner.pending.push(path);
  }
}

/// Route links the OS handed us. The sign-in callback (`academorix://auth/callback`) goes to the
/// webview as an event, not a route. Foreign links are dropped; the log records the scheme only
/// (a path can carry a person's id).
pub fn open_urls(app: &AppHandle, urls: &[Url]) {
  for url in urls {
    if crate::auth::handle_url(app, url) {
      continue;
    }
    match links::in_app_path(url) {
      Some(path) => open_path(app, path),
      None => log::warn!("ignored link with scheme {}", url.scheme()),
    }
  }
}

/// Hand a link to the system browser (or mail / phone app). Only `Link::External` URLs get here.
fn open_external(app: &AppHandle, url: &Url) {
  if let Err(e) = tauri_plugin_opener::OpenerExt::opener(app).open_url(url.as_str(), None::<&str>) {
    log::warn!("could not open a {} link in the browser: {e}", url.scheme());
  }
}

/// Webview navigation guard, for every screen at once: the window only ever shows the
/// console's own routes. The app's own pages load; a console link becomes a route in the SPA
/// (the remote site would have no IPC); any other web, mail or phone link opens in the system
/// browser; everything else is dropped. Returns whether the webview may load `url`.
pub fn allow_navigation(app: &AppHandle, url: &Url) -> bool {
  match links::classify(url) {
    links::Link::App => true,
    links::Link::Route(path) => {
      open_path(app, path);
      false
    }
    links::Link::External => {
      open_external(app, url);
      false
    }
    links::Link::Drop => {
      log::warn!("refused a navigation to a {} link", url.scheme());
      false
    }
  }
}

/// `window.open` and `target="_blank"`: the same rule, and never a second webview.
pub fn new_window(app: &AppHandle, url: &Url) -> tauri::webview::NewWindowResponse<tauri::Wry> {
  match links::classify(url) {
    // The app's own page in a new window is the same console: show it in this one.
    links::Link::App => {
      let path = match url.query() {
        Some(q) => format!("{}?{q}", url.path()),
        None => url.path().to_string(),
      };
      open_path(app, path);
    }
    links::Link::Route(path) => open_path(app, path),
    links::Link::External => open_external(app, url),
    links::Link::Drop => log::warn!("refused a new window for a {} link", url.scheme()),
  }
  tauri::webview::NewWindowResponse::Deny
}

/// Native full screen hides the window buttons, so the page drops its inset for them: the main
/// window tells it whenever that changes (`desktop:fullscreen`, payload `true` / `false`).
pub fn on_window_event(window: &Window, event: &tauri::WindowEvent) {
  use std::sync::atomic::{AtomicBool, Ordering};
  static FULLSCREEN: AtomicBool = AtomicBool::new(false);
  if !OVERLAY_TITLE_BAR || window.label() != MAIN_WINDOW {
    return;
  }
  if let tauri::WindowEvent::Resized(_) = event {
    let now = window.is_fullscreen().unwrap_or(false);
    if FULLSCREEN.swap(now, Ordering::SeqCst) != now {
      let _ = window.emit_to(MAIN_WINDOW, EVENT_FULLSCREEN, now);
    }
  }
}

/// Only the main window receives links and updates; the kiosk and schedule windows load the
/// same page, so their `desktop_ready` must not drain what is waiting for the main one.
#[tauri::command]
pub fn desktop_ready(window: Window, shell: State<'_, Shell>) -> ReadyState {
  if window.label() != MAIN_WINDOW {
    return ReadyState { navigate: Vec::new(), update: None };
  }
  let mut inner = shell.lock();
  inner.ready = true;
  ReadyState {
    navigate: std::mem::take(&mut inner.pending),
    update: inner.update.as_ref().map(|u| u.version.clone()),
  }
}

#[tauri::command]
pub async fn install_update(app: AppHandle, shell: State<'_, Shell>) -> Result<(), String> {
  let update = shell.lock().update.take().ok_or_else(|| "no_update".to_string())?;
  if let Err(e) = update.download_and_install(|_, _| {}, || {}).await {
    log::warn!("update install failed: {e}");
    // Keep it staged so the user can try again.
    shell.lock().update = Some(update);
    return Err("update_failed".to_string());
  }
  app.restart()
}

/// Looks for an update once. Answers whether one is staged (the page offers "Restart to update").
async fn check_once(app: &AppHandle) -> bool {
  let updater = match app.updater() {
    Ok(u) => u,
    Err(e) => {
      log::warn!("updater unavailable: {e}");
      return false;
    }
  };
  match updater.check().await {
    Ok(Some(update)) => {
      let version = update.version.clone();
      log::info!("update {version} available");
      let ready = {
        let shell = app.state::<Shell>();
        let mut inner = shell.lock();
        inner.update = Some(update);
        inner.ready
      };
      if ready {
        let _ = app.emit_to(MAIN_WINDOW, EVENT_UPDATE, version);
      }
      true
    }
    Ok(None) => {
      log::info!("no update available");
      false
    }
    Err(e) => {
      log::warn!("update check failed: {e}");
      false
    }
  }
}

/// "Check for Updates…" (only in a build with an updater). A found update reaches the page the
/// usual way; otherwise a small native message says there is nothing newer (`none`, already in
/// the person's language).
pub fn check_now(app: AppHandle, title: String, none: String) {
  tauri::async_runtime::spawn(async move {
    let staged = app.state::<Shell>().lock().update.is_some();
    if staged || check_once(&app).await {
      focus_main(&app);
      return;
    }
    app.dialog().message(none).title(title).show(|_| {});
  });
}

/// Check for an update shortly after launch and every few hours; stops once one is staged.
pub fn spawn_update_checks(app: AppHandle) {
  std::thread::spawn(move || {
    std::thread::sleep(FIRST_CHECK_DELAY);
    loop {
      let _ = tauri::async_runtime::block_on(check_once(&app));
      if app.state::<Shell>().lock().update.is_some() {
        break;
      }
      std::thread::sleep(CHECK_EVERY);
    }
  });
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn the_user_agent_names_the_app_and_the_platform_and_nothing_else() {
    let mac = user_agent("macos", "1.2.3");
    assert!(mac.contains("AcademorixDesktop/1.2.3"));
    assert!(mac.contains("Macintosh"));
    assert!(user_agent("windows", "1.2.3").contains("Windows NT"));
    assert!(user_agent("linux", "1.2.3").contains("Linux"));
    // The server must read it as the app, never as a browser.
    for browser in ["Chrome/", "Safari/", "Firefox/", "Edg/"] {
      assert!(!mac.contains(browser), "{browser}");
    }
  }
}
