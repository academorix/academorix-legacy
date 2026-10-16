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

use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder, Window, WindowEvent};

use crate::shell;

pub const KIOSK_WINDOW: &str = "kiosk";
pub const SCHEDULE_WINDOW: &str = "schedule";
const KIOSK_PATH: &str = "front-desk/kiosk";
const SCHEDULE_PATH: &str = "schedule/calendar";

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

/// Opens the window `label` on the console route `path`, or brings the open one forward.
fn open_window(
  app: &AppHandle,
  label: &str,
  path: &str,
  title: &str,
  fullscreen: bool,
) -> Result<(), String> {
  if let Some(window) = app.get_webview_window(label) {
    let _ = window.unminimize();
    let _ = window.show();
    return window.set_focus().map_err(|e| e.to_string());
  }
  // Same navigation guard as the main window: a console link is routed in-app, never loaded.
  let nav_handle = app.clone();
  WebviewWindowBuilder::new(app, label, WebviewUrl::App(path.into()))
    .title(title)
    .inner_size(1280.0, 800.0)
    .min_inner_size(1024.0, 600.0)
    .fullscreen(fullscreen)
    .on_navigation(move |url| shell::allow_navigation(&nav_handle, url))
    .build()
    .map(|_| ())
    .map_err(|e| e.to_string())
}

/// The fullscreen check-in station.
#[tauri::command]
pub async fn open_kiosk(app: AppHandle) -> Result<(), String> {
  open_window(&app, KIOSK_WINDOW, KIOSK_PATH, "Academorix Check-in", true)
}

/// The schedule in its own window, beside the front desk.
#[tauri::command]
pub async fn open_schedule_window(app: AppHandle) -> Result<(), String> {
  open_window(&app, SCHEDULE_WINDOW, SCHEDULE_PATH, "Academorix Schedule", false)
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
