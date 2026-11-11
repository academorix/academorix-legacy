//! The first-run welcome's window (the page is `src/components/onboarding/desktop-welcome.tsx`).
//!
//! A first install opens ONE window size for the welcome and for the app after it, derived
//! from the screen (`default_size`: about 82% of its work area, 16:10, at most 1440 × 900),
//! centred. Nothing is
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
/// Room left around the window on a screen too small for the minimum size.
const SCREEN_MARGIN: (f64, f64) = (48.0, 48.0);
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

/// Staging / debug builds only: `ACADEMORIX_OPENING_AV_OFFSET_MS=<milliseconds>` at launch changes
/// the opening's fixed picture delay without a rebuild (`lib/opening-audio.ts`). The script to
/// hand it to the page, or none.
pub fn opening_offset_script(app: &AppHandle) -> Option<String> {
  if !testing_build(app) {
    return None;
  }
  let raw = std::env::var("ACADEMORIX_OPENING_AV_OFFSET_MS").ok()?;
  offset_script(&raw)
}

/// Only a plain number of milliseconds within a second either way becomes script.
fn offset_script(raw: &str) -> Option<String> {
  let ms: f64 = raw.trim().parse().ok()?;
  (ms.is_finite() && ms.abs() <= 1000.0)
    .then(|| format!("window.__ACADEMORIX_OPENING_AV_OFFSET_MS__ = {ms};"))
}

/// What the opening's audio reported and the picture delay it used, once per opening, in the
/// app's log (no personal data: five numbers), so the fixed correction can be tuned.
#[tauri::command]
pub fn desktop_log_opening(
  window: Window,
  output_latency_ms: Option<f64>,
  base_latency_ms: Option<f64>,
  offset_ms: f64,
  picture_delay_ms: f64,
  sample_rate: f64,
) {
  if window.label() != MAIN_WINDOW {
    return;
  }
  log::info!(
    "opening audio: outputLatency={output_latency_ms:?} ms, baseLatency={base_latency_ms:?} ms, fixed offset={offset_ms} ms, picture delayed {picture_delay_ms} ms, sample rate {sample_rate} Hz"
  );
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

/// The window's size on a first install (the welcome and the app after it), from the screen it
/// opens on: about 82% of the work area, 16:10, at most 1440 × 900 and at least `min`; on a
/// small screen it leaves a margin rather than filling it. Logical points in, logical points out.
pub fn default_size(work_area: Option<(f64, f64)>, min: (f64, f64)) -> (f64, f64) {
  const SHARE: f64 = 0.82;
  const RATIO: f64 = 1.6;
  const MAX: (f64, f64) = (1440.0, 900.0);
  let Some((screen_w, screen_h)) = work_area else { return MAX.min_each((1280.0, 800.0)) };
  // 82% of each side, then the narrower of the two decides, so the shape stays 16:10.
  let height = (screen_h * SHARE).min(screen_w * SHARE / RATIO);
  let (mut w, mut h) = (height * RATIO, height);
  if w > MAX.0 {
    (w, h) = MAX;
  }
  // Never below the smallest useful window…
  w = w.max(min.0);
  h = h.max(min.1);
  // …unless the screen itself is smaller: then a margin is left around the window.
  w = w.min((screen_w - SCREEN_MARGIN.0).max(640.0));
  h = h.min((screen_h - SCREEN_MARGIN.1).max(480.0));
  (w.round(), h.round())
}

trait MinEach {
  fn min_each(self, other: Self) -> Self;
}
impl MinEach for (f64, f64) {
  fn min_each(self, other: Self) -> Self {
    (self.0.min(other.0), self.1.min(other.1))
  }
}

/// The work area (the screen without the menu bar, Dock or taskbar) of the screen the window
/// opens on, in logical points: the primary one, where a new window is centred.
pub fn screen(app: &AppHandle) -> Option<(f64, f64)> {
  let monitor = app.primary_monitor().ok()??;
  let size = monitor.work_area().size.to_logical::<f64>(monitor.scale_factor());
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
  fn the_first_window_is_sized_from_the_screen() {
    let min = (1024.0, 640.0);
    // Work areas in logical points: a 13" laptop, a 14" MacBook Pro, the owner's scaled
    // display, an external monitor.
    assert_eq!(default_size(Some((1280.0, 800.0)), min), (1050.0, 656.0));
    assert_eq!(default_size(Some((1512.0, 982.0)), min), (1240.0, 775.0));
    assert_eq!(default_size(Some((1800.0, 1169.0)), min), (1440.0, 900.0));
    assert_eq!(default_size(Some((2560.0, 1440.0)), min), (1440.0, 900.0));
    // Always 16:10 between the floor and the cap.
    for screen in [(1280.0, 800.0), (1512.0, 982.0), (1680.0, 1050.0), (1920.0, 1080.0)] {
      let (w, h) = default_size(Some(screen), min);
      assert!((w / h - 1.6).abs() < 0.01, "{screen:?} gave {w} x {h}");
      assert!(w <= 1440.0 && h <= 900.0 && w >= 1024.0 && h >= 640.0);
    }
    // A wide, short screen: the height decides.
    assert_eq!(default_size(Some((2560.0, 1000.0)), min), (1312.0, 820.0));
    // Smaller than the minimum window: the minimum, then a margin so it never fills the screen.
    assert_eq!(default_size(Some((1100.0, 700.0)), min), (1024.0, 640.0));
    assert_eq!(default_size(Some((1024.0, 640.0)), min), (976.0, 592.0));
    // No screen known: the old default, never larger than the cap.
    assert_eq!(default_size(None, min), (1280.0, 800.0));
  }

  #[test]
  fn the_opening_offset_override_is_a_plain_number_or_nothing() {
    assert_eq!(
      offset_script("120").as_deref(),
      Some("window.__ACADEMORIX_OPENING_AV_OFFSET_MS__ = 120;")
    );
    assert_eq!(
      offset_script(" -40.5 ").as_deref(),
      Some("window.__ACADEMORIX_OPENING_AV_OFFSET_MS__ = -40.5;")
    );
    for bad in ["", "abc", "1;alert(1)", "NaN", "inf", "5000"] {
      assert_eq!(offset_script(bad), None, "{bad}");
    }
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
