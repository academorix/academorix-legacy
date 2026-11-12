//! The extra console windows: the front-desk check-in station (fullscreen) and the schedule
//! beside it (backlog 3D.7).
//!
//! Both load the same SPA as the main window, on their own route, so a front desk can keep the
//! station on one screen and the schedule on another. A window is opened by label: asking for
//! one that is already open only brings it to the front.
//!
//! The page owns the PIN lock (a device-local hash, `src/lib/kiosk-lock.ts`). Rust only needs to
//! know whether the station is locked, so a locked kiosk window cannot be closed from the
//! keyboard (Alt+F4 / Ctrl+W) until the PIN is entered. The page reports it with
//! `set_kiosk_locked` and closes the window itself with `exit_kiosk` once unlocked.
//!
//! Window creation lives in `async` commands: building a window from a synchronous command
//! deadlocks on Windows.
use std::sync::atomic::{AtomicBool, Ordering};

use tauri::{
  AppHandle, Manager, State, Url, WebviewUrl, WebviewWindowBuilder, Window, WindowEvent,
};

use crate::{links, shell};

pub const KIOSK_WINDOW: &str = "kiosk";
pub const SCHEDULE_WINDOW: &str = "schedule";
const KIOSK_PATH: &str = "front-desk/kiosk";
const SCHEDULE_PATH: &str = "schedule/calendar";
/// The only pages the station's webview may load: itself, and the sign-in screens an ended
/// session lands on. Every other navigation of that window is refused.
const KIOSK_PAGES: [&str; 4] = [
  "/front-desk/kiosk",
  "/sign-in",
  "/signed-out",
  "/session-expired",
];

/// Whether the check-in station is showing its lock screen.
#[derive(Default)]
pub struct Kiosk {
  locked: AtomicBool,
}

impl Kiosk {
  fn is_locked(&self) -> bool {
    self.locked.load(Ordering::SeqCst)
  }

  fn set_locked(&self, locked: bool) {
    self.locked.store(locked, Ordering::SeqCst);
  }
}

fn allow_kiosk_navigation(url: &Url) -> bool {
  matches!(url.scheme(), "tauri" | "http" | "https")
    && links::is_app_origin(url)
    && KIOSK_PAGES.iter().any(|&page| {
      let path = url.path();
      path == page || path.strip_prefix(page).is_some_and(|rest| rest.starts_with('/'))
    })
}

/// Opens the window `label` on the console route `path`, or brings the open one forward.
/// `station` makes it the check-in station: fullscreen, undecorated, and locked to its own pages.
fn open_window(
  app: &AppHandle,
  label: &str,
  path: &str,
  title: &str,
  station: bool,
) -> Result<(), String> {
  if let Some(window) = app.get_webview_window(label) {
    let _ = window.unminimize();
    let _ = window.show();
    return window.set_focus().map_err(|e| e.to_string());
  }
  // The schedule gets the main window's guard (a console link is routed in-app, never loaded);
  // the station refuses everything but its own pages.
  let nav_handle = app.clone();
  let window_handle = app.clone();
  WebviewWindowBuilder::new(app, label, WebviewUrl::App(path.into()))
    .title(title)
    .inner_size(1280.0, 800.0)
    .min_inner_size(1024.0, 600.0)
    .fullscreen(station)
    .user_agent(&shell::user_agent(std::env::consts::OS, env!("CARGO_PKG_VERSION")))
    .decorations(!station)
    .on_navigation(move |url| {
      if station {
        allow_kiosk_navigation(url)
      } else {
        shell::allow_navigation(&nav_handle, url)
      }
    })
    // The station never opens anything else; the schedule follows the main window's rule.
    .on_new_window(move |url, _features| {
      if station {
        tauri::webview::NewWindowResponse::Deny
      } else {
        shell::new_window(&window_handle, &url)
      }
    })
    .build()
    .map(|_| ())
    .map_err(|e| e.to_string())
}

/// Whether the window `label` may open a window that carries the full console. The check-in
/// station may not, locked or not: it is confined to its own page, and a second window would be
/// a way out of it. (Its capability does not grant these commands either; this is the shell's
/// own refusal, whatever a capability file says.)
fn may_open_console_window(label: &str) -> bool {
  label != KIOSK_WINDOW
}

/// Opens the fullscreen check-in station (the menu and the main window's command).
pub async fn open_station(app: AppHandle) -> Result<(), String> {
  open_window(&app, KIOSK_WINDOW, KIOSK_PATH, "Academorix Check-in", true)
}

/// Opens the schedule in its own window, beside the front desk (the menu and the command).
/// Never while the station is locked: nothing that carries the console opens over a locked
/// station, whoever asks (a menu item, the Dock, another window).
pub async fn open_schedule(app: AppHandle) -> Result<(), String> {
  if app.state::<Kiosk>().is_locked() {
    return Err("station_locked".to_string());
  }
  open_window(&app, SCHEDULE_WINDOW, SCHEDULE_PATH, "Academorix Schedule", false)
}

/// The fullscreen check-in station.
#[tauri::command]
pub async fn open_kiosk(window: Window, app: AppHandle) -> Result<(), String> {
  if !may_open_console_window(window.label()) {
    return Err("not_from_the_station".to_string());
  }
  open_station(app).await
}

/// The schedule in its own window, beside the front desk.
#[tauri::command]
pub async fn open_schedule_window(window: Window, app: AppHandle) -> Result<(), String> {
  if !may_open_console_window(window.label()) {
    return Err("not_from_the_station".to_string());
  }
  open_schedule(app).await
}

/// The station page reports its lock state (only the kiosk window's report counts).
#[tauri::command]
pub fn set_kiosk_locked(window: Window, kiosk: State<'_, Kiosk>, locked: bool) {
  if window.label() == KIOSK_WINDOW {
    kiosk.set_locked(locked);
  }
}

/// Closes the station. The page calls it after the PIN was accepted (or the lock is off).
#[tauri::command]
pub fn exit_kiosk(window: Window, kiosk: State<'_, Kiosk>) -> Result<(), String> {
  if window.label() != KIOSK_WINDOW {
    return Err("not_kiosk".to_string());
  }
  kiosk.set_locked(false);
  window.close().map_err(|e| e.to_string())
}

/// Window events for the whole app: a locked station refuses to close.
pub fn on_window_event(window: &Window, event: &WindowEvent) {
  if window.label() != KIOSK_WINDOW {
    return;
  }
  match event {
    WindowEvent::CloseRequested { api, .. } => {
      if window.state::<Kiosk>().is_locked() {
        api.prevent_close();
      }
    }
    WindowEvent::Destroyed => window.state::<Kiosk>().set_locked(false),
    _ => {}
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  fn allowed(url: &str) -> bool {
    allow_kiosk_navigation(&Url::parse(url).expect("a valid test url"))
  }

  #[test]
  fn the_station_may_load_its_own_page_and_the_sign_in_screens() {
    assert!(allowed("tauri://localhost/front-desk/kiosk"));
    assert!(allowed("http://tauri.localhost/front-desk/kiosk?x=1"));
    assert!(allowed("http://localhost:3200/signed-out"));
    assert!(allowed("http://localhost:3200/sign-in"));
  }

  #[test]
  fn the_station_opens_no_window_that_carries_the_console() {
    assert!(!may_open_console_window(KIOSK_WINDOW));
    assert!(may_open_console_window(shell::MAIN_WINDOW));
    assert!(may_open_console_window(SCHEDULE_WINDOW));
  }

  #[test]
  fn everything_else_is_refused() {
    assert!(!allowed("tauri://localhost/front-desk"));
    assert!(!allowed("tauri://localhost/front-desk/kiosks"));
    assert!(!allowed("tauri://localhost/people/athletes/ath_1"));
    assert!(!allowed("https://evil.example/front-desk/kiosk"));
    assert!(!allowed("about:blank"));
    assert!(!allowed("data:text/html,<p>x</p>"));
  }
}
