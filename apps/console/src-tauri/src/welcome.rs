//! The first-run welcome's window (the page is `src/components/onboarding/desktop-welcome.tsx`).
//!
//! While the welcome shows, the main window is a compact, centred window (about 1160 × 720
//! points, never larger than the screen), not maximised, and the saved window state is not
//! applied. Rust decides this when it creates the window, so nothing flashes large first:
//!
//! * "Seen" is a marker file in the app's data folder (`welcomed`, empty; no personal data).
//!   No marker at launch means the welcome is due: the window is built at the welcome size and
//!   the page is told through an initialization script (`window.__ACADEMORIX_WELCOME__`).
//! * `desktop_welcome_done` (the page calls it when the welcome is finished or skipped) writes
//!   the marker and moves the window to where it would have opened: the state window-state
//!   saved for it, or the default size centred on a first install. The move is eased over a
//!   few frames unless the person asked for reduced motion.
//!
//! The saved state is read here from window-state's own file, once, before the plugin's
//! listeners record the compact window over it in memory. If that file cannot be read the
//! default size is used, which is also what a first install gets.
use std::path::PathBuf;
use std::time::Duration;

use serde::Deserialize;
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, State, WebviewWindow, Window};

use crate::MAIN_WINDOW;

const MARKER: &str = "welcomed";
const SKIP_ENV: &str = "ACADEMORIX_SKIP_WELCOME";
/// The welcome window, in logical points.
const WELCOME_SIZE: (f64, f64) = (1160.0, 720.0);
/// Room left around the window on a small screen (menu bar, Dock, taskbar).
const SCREEN_MARGIN: (f64, f64) = (48.0, 96.0);
/// Runs before any page script of the main window, on every load.
pub const PAGE_FLAG: &str = "window.__ACADEMORIX_WELCOME__ = true;";
const FRAMES: u32 = 14;
const FRAME: Duration = Duration::from_millis(16);

/// One window's entry in window-state's file (physical pixels); the fields we use.
#[derive(Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct Saved {
  width: u32,
  height: u32,
  x: i32,
  y: i32,
  #[serde(default)]
  maximized: bool,
  #[serde(default)]
  fullscreen: bool,
}

/// What `desktop_welcome_done` needs from launch time.
#[derive(Default)]
pub struct Welcome {
  /// The main window's saved state, read before the welcome window replaced it in memory.
  saved: Option<Saved>,
}

fn marker(app: &AppHandle) -> Option<PathBuf> {
  app.path().app_data_dir().ok().map(|dir| dir.join(MARKER))
}

/// Whether this install has not seen (or skipped) the welcome. A data folder that cannot be
/// resolved counts as seen: the person is never held behind a welcome that cannot be dismissed.
///
/// `ACADEMORIX_SKIP_WELCOME` (any value) turns the welcome off for a run: the automated smoke
/// test starts a fresh install and expects the sign-in screen (`e2e/wdio.conf.mjs`).
pub fn pending(app: &AppHandle) -> bool {
  std::env::var_os(SKIP_ENV).is_none() && marker(app).is_some_and(|m| !m.exists())
}

/// The main window's entry in window-state's file, if there is a usable one.
pub fn saved_state(json: &str) -> Option<Saved> {
  let all: std::collections::HashMap<String, Saved> = serde_json::from_str(json).ok()?;
  all.get(MAIN_WINDOW).copied().filter(|s| s.width >= 200 && s.height >= 200)
}

/// Read the saved state for later (call once at launch, in welcome mode).
pub fn remember_saved_state(app: &AppHandle) -> Welcome {
  let saved = app
    .path()
    .app_config_dir()
    .ok()
    .map(|dir| dir.join(tauri_plugin_window_state::DEFAULT_FILENAME))
    .and_then(|file| std::fs::read_to_string(file).ok())
    .and_then(|json| saved_state(&json));
  Welcome { saved }
}

/// The welcome size clamped to a screen of `screen` logical points.
pub fn welcome_size(screen: Option<(f64, f64)>) -> (f64, f64) {
  match screen {
    Some((w, h)) => (
      WELCOME_SIZE.0.min((w - SCREEN_MARGIN.0).max(640.0)),
      WELCOME_SIZE.1.min((h - SCREEN_MARGIN.1).max(480.0)),
    ),
    None => WELCOME_SIZE,
  }
}

/// The primary screen in logical points.
pub fn screen(app: &AppHandle) -> Option<(f64, f64)> {
  let monitor = app.primary_monitor().ok()??;
  let size = monitor.size().to_logical::<f64>(monitor.scale_factor());
  Some((size.width, size.height))
}

/// Where the window goes after the welcome: `(size, position)` in physical pixels.
fn target(window: &WebviewWindow, saved: Option<Saved>) -> Option<(PhysicalSize<u32>, PhysicalPosition<i32>)> {
  if let Some(s) = saved {
    return Some((PhysicalSize::new(s.width, s.height), PhysicalPosition::new(s.x, s.y)));
  }
  // A first install: the configured default size, centred on the screen the window is on.
  let config = window.app_handle().config();
  let default = config.app.windows.iter().find(|w| w.label == MAIN_WINDOW)?;
  let monitor = window.current_monitor().ok()??;
  let scale = monitor.scale_factor();
  let (mw, mh) = (monitor.size().width as f64, monitor.size().height as f64);
  let w = (default.width * scale).min(mw);
  let h = (default.height * scale).min(mh);
  let x = monitor.position().x as f64 + (mw - w) / 2.0;
  let y = monitor.position().y as f64 + (mh - h) / 2.0;
  Some((
    PhysicalSize::new(w.round() as u32, h.round() as u32),
    PhysicalPosition::new(x.round() as i32, y.round() as i32),
  ))
}

/// Ease-out cubic: fast first, settling at the end.
fn ease(t: f64) -> f64 {
  1.0 - (1.0 - t).powi(3)
}

fn lerp(from: f64, to: f64, t: f64) -> f64 {
  from + (to - from) * t
}

/// The welcome is over: remember it and give the window its normal place. Only the main
/// window's word counts. `animate` is false when the person prefers reduced motion.
#[tauri::command]
pub async fn desktop_welcome_done(
  app: AppHandle,
  window: Window,
  welcome: State<'_, Welcome>,
  animate: bool,
) -> Result<(), String> {
  if window.label() != MAIN_WINDOW {
    return Ok(());
  }
  let Some(file) = marker(&app) else { return Ok(()) };
  if file.exists() {
    // Already done in an earlier run (or twice in this one): the window stays where it is.
    return Ok(());
  }
  if let Some(dir) = file.parent() {
    let _ = std::fs::create_dir_all(dir);
  }
  if let Err(e) = std::fs::write(&file, b"") {
    log::warn!("could not record that the welcome was seen: {e}");
  }

  let Some(main) = app.get_webview_window(MAIN_WINDOW) else { return Ok(()) };
  let saved = welcome.saved;
  let Some((size, position)) = target(&main, saved) else { return Ok(()) };
  let (from_size, from_position) = match (main.inner_size(), main.outer_position()) {
    (Ok(s), Ok(p)) => (s, p),
    _ => (size, position),
  };

  // Off the async runtime's threads: the frames sleep.
  tauri::async_runtime::spawn_blocking(move || {
    if animate {
      for frame in 1..FRAMES {
        let t = ease(f64::from(frame) / f64::from(FRAMES));
        let _ = main.set_size(PhysicalSize::new(
          lerp(f64::from(from_size.width), f64::from(size.width), t).round() as u32,
          lerp(f64::from(from_size.height), f64::from(size.height), t).round() as u32,
        ));
        let _ = main.set_position(PhysicalPosition::new(
          lerp(f64::from(from_position.x), f64::from(position.x), t).round() as i32,
          lerp(f64::from(from_position.y), f64::from(position.y), t).round() as i32,
        ));
        std::thread::sleep(FRAME);
      }
    }
    let _ = main.set_size(size);
    let _ = main.set_position(position);
    if let Some(s) = saved {
      if s.fullscreen {
        let _ = main.set_fullscreen(true);
      } else if s.maximized {
        let _ = main.maximize();
      }
    }
  })
  .await
  .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn the_welcome_window_never_exceeds_the_screen() {
    assert_eq!(welcome_size(None), WELCOME_SIZE);
    assert_eq!(welcome_size(Some((1728.0, 1117.0))), WELCOME_SIZE);
    assert_eq!(welcome_size(Some((1280.0, 720.0))), (1160.0, 624.0));
    assert_eq!(welcome_size(Some((1024.0, 640.0))), (976.0, 544.0));
    assert_eq!(welcome_size(Some((300.0, 200.0))), (640.0, 480.0));
  }

  #[test]
  fn the_saved_state_is_the_main_windows_entry() {
    let json = r#"{"main":{"width":2880,"height":1700,"x":40,"y":-20,"prev_x":0,"prev_y":0,
      "maximized":true,"visible":true,"decorated":true,"fullscreen":false},
      "schedule":{"width":900,"height":700,"x":0,"y":0}}"#;
    let saved = saved_state(json).expect("the main window's entry");
    assert_eq!((saved.width, saved.height, saved.x, saved.y), (2880, 1700, 40, -20));
    assert!(saved.maximized && !saved.fullscreen);
    assert_eq!(saved_state(r#"{"schedule":{"width":900,"height":700,"x":0,"y":0}}"#), None);
    assert_eq!(saved_state(r#"{"main":{"width":0,"height":0,"x":0,"y":0}}"#), None);
    assert_eq!(saved_state("not json"), None);
  }

  #[test]
  fn the_resize_eases_from_start_to_end() {
    assert_eq!(ease(0.0), 0.0);
    assert_eq!(ease(1.0), 1.0);
    assert!(ease(0.5) > 0.5);
    assert_eq!(lerp(100.0, 200.0, 0.25), 125.0);
  }
}
