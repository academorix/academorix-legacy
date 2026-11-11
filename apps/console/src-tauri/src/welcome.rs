//! The first-run welcome's window (the page is `src/components/onboarding/desktop-welcome.tsx`).
//!
//! A first install opens ONE window size for the welcome and for the app after it: the
//! configured default (1280 × 800 points), centred, never larger than the screen. Nothing is
//! resized or moved when the welcome ends. Rust decides this when it creates the window:
//!
//! * "Seen" is a marker file in the app's data folder (`welcomed`, empty; no personal data).
//!   No marker at launch means the welcome is due: the page is told through an initialization
//!   script (`window.__ACADEMORIX_WELCOME__`), and the saved window state is neither applied
//!   nor recorded for this run (`FIRST_RUN`, read by window-state's filter in `lib.rs`), so a
//!   quit during the welcome saves nothing. Window state is remembered from the next launch.
//! * `desktop_welcome_done` (the page calls it when the welcome is finished or skipped) writes
//!   the marker.
//! * Non-production builds can show it again, to review it without reinstalling: launch with
//!   `ACADEMORIX_SHOW_WELCOME=1`, or Help → "Show welcome again" (`desktop:welcome` to the page).
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};

use tauri::{AppHandle, Manager, Window};

use crate::MAIN_WINDOW;

const MARKER: &str = "welcomed";
const SKIP_ENV: &str = "ACADEMORIX_SKIP_WELCOME";
/// Non-production builds only: show the welcome again at this launch (any value).
const SHOW_ENV: &str = "ACADEMORIX_SHOW_WELCOME";
const EVENT_SHOW: &str = "desktop:welcome";
/// Room left around the window on a small screen (menu bar, Dock, taskbar).
const SCREEN_MARGIN: (f64, f64) = (48.0, 96.0);
/// Runs before any page script of the main window, on every load.
pub const PAGE_FLAG: &str = "window.__ACADEMORIX_WELCOME__ = true;";

/// This run started with the welcome: the main window's state is not tracked (see above).
static FIRST_RUN: AtomicBool = AtomicBool::new(false);

/// window-state's filter: which windows it restores and records.
pub fn tracks_window_state(label: &str) -> bool {
  !(label == MAIN_WINDOW && FIRST_RUN.load(Ordering::SeqCst))
}

fn marker(app: &AppHandle) -> Option<PathBuf> {
  app.path().app_data_dir().ok().map(|dir| dir.join(MARKER))
}

/// Whether this install has not seen (or skipped) the welcome; call once, before the main
/// window is built. A data folder that cannot be resolved counts as seen: the person is never
/// held behind a welcome that cannot be dismissed.
///
/// `ACADEMORIX_SKIP_WELCOME` (any value) turns the welcome off for a run: the automated smoke
/// test starts a fresh install and expects the sign-in screen (`e2e/wdio.conf.mjs`).
pub fn begin(app: &AppHandle) -> bool {
  if testing_build(app) && std::env::var_os(SHOW_ENV).is_some() {
    forget(app);
  }
  let pending = std::env::var_os(SKIP_ENV).is_none() && marker(app).is_some_and(|m| !m.exists());
  FIRST_RUN.store(pending, Ordering::SeqCst);
  pending
}

/// A build that is not production (staging's identifier, or a debug build): the only builds
/// where the welcome can be shown again on request, so the owner can review it.
pub fn testing_build(app: &AppHandle) -> bool {
  cfg!(debug_assertions) || app.config().identifier.ends_with(".staging")
}

fn forget(app: &AppHandle) {
  if let Some(file) = marker(app) {
    let _ = std::fs::remove_file(file);
  }
}

/// Help → "Show welcome again" (non-production builds): forget it was seen and show it now.
pub fn show_again(app: &AppHandle) {
  use tauri::Emitter;
  if !testing_build(app) {
    return;
  }
  forget(app);
  crate::shell::focus_main(app);
  let _ = app.emit_to(MAIN_WINDOW, EVENT_SHOW, true);
}

/// `wanted` (logical points) made to fit a screen of `screen` logical points, with a margin.
pub fn fit(wanted: (f64, f64), screen: Option<(f64, f64)>) -> (f64, f64) {
  match screen {
    Some((w, h)) => (
      wanted.0.min((w - SCREEN_MARGIN.0).max(640.0)),
      wanted.1.min((h - SCREEN_MARGIN.1).max(480.0)),
    ),
    None => wanted,
  }
}

/// The primary screen in logical points.
pub fn screen(app: &AppHandle) -> Option<(f64, f64)> {
  let monitor = app.primary_monitor().ok()??;
  let size = monitor.size().to_logical::<f64>(monitor.scale_factor());
  Some((size.width, size.height))
}

/// The welcome is over: remember it. The window stays exactly as it is. Only the main
/// window's word counts.
#[tauri::command]
pub fn desktop_welcome_done(app: AppHandle, window: Window) {
  if window.label() != MAIN_WINDOW {
    return;
  }
  let Some(file) = marker(&app) else { return };
  if file.exists() {
    return;
  }
  if let Some(dir) = file.parent() {
    let _ = std::fs::create_dir_all(dir);
  }
  if let Err(e) = std::fs::write(&file, b"") {
    log::warn!("could not record that the welcome was seen: {e}");
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn the_window_never_exceeds_the_screen() {
    let wanted = (1280.0, 800.0);
    assert_eq!(fit(wanted, None), wanted);
    assert_eq!(fit(wanted, Some((1512.0, 982.0))), wanted);
    assert_eq!(fit(wanted, Some((1280.0, 720.0))), (1232.0, 624.0));
    assert_eq!(fit(wanted, Some((1024.0, 640.0))), (976.0, 544.0));
    assert_eq!(fit(wanted, Some((300.0, 200.0))), (640.0, 480.0));
  }

  #[test]
  fn a_first_run_does_not_track_the_main_windows_state() {
    FIRST_RUN.store(true, Ordering::SeqCst);
    assert!(!tracks_window_state(MAIN_WINDOW));
    assert!(tracks_window_state("schedule"));
    FIRST_RUN.store(false, Ordering::SeqCst);
    assert!(tracks_window_state(MAIN_WINDOW));
  }
}
