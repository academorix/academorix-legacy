//! How the app behaves on this computer (the welcome's last page): whether it keeps its icon in
//! the menu bar / system tray, and whether the Dock / taskbar shows the unread count. Both are
//! on by default. Kept in a small JSON file in the app's data folder so the shell can honour
//! them before the page has loaded; no personal data. "Open at login" is the OS's own record
//! (`startup.rs`), not stored here.
use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Window};

use crate::MAIN_WINDOW;

const FILE: &str = "shell-prefs.json";

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(default)]
pub struct ShellPrefs {
  /// Keep the icon in the menu bar (macOS) / the system tray.
  pub tray: bool,
  /// Show the unread count on the Dock icon / taskbar button.
  pub badge: bool,
}

impl Default for ShellPrefs {
  fn default() -> Self {
    Self { tray: true, badge: true }
  }
}

fn file(app: &AppHandle) -> Option<PathBuf> {
  app.path().app_data_dir().ok().map(|dir| dir.join(FILE))
}

/// A missing or unreadable file is the defaults.
pub fn parse(json: &str) -> ShellPrefs {
  serde_json::from_str(json).unwrap_or_default()
}

pub fn load(app: &AppHandle) -> ShellPrefs {
  file(app)
    .and_then(|f| std::fs::read_to_string(f).ok())
    .map(|json| parse(&json))
    .unwrap_or_default()
}

fn save(app: &AppHandle, prefs: ShellPrefs) {
  let Some(file) = file(app) else { return };
  if let Some(dir) = file.parent() {
    let _ = std::fs::create_dir_all(dir);
  }
  let written = serde_json::to_string(&prefs)
    .map_err(|e| e.to_string())
    .and_then(|json| std::fs::write(&file, json).map_err(|e| e.to_string()));
  if let Err(e) = written {
    log::warn!("could not save the shell preferences: {e}");
  }
}

#[tauri::command]
pub fn desktop_shell_prefs(app: AppHandle) -> ShellPrefs {
  crate::native::prefs(&app)
}

/// Change them: saved, and applied at once (the tray icon appears or goes, the badge is shown
/// or cleared). Only the main window's word counts.
#[tauri::command]
pub fn desktop_set_shell_prefs(app: AppHandle, window: Window, tray: bool, badge: bool) -> ShellPrefs {
  if window.label() != MAIN_WINDOW {
    return crate::native::prefs(&app);
  }
  let prefs = ShellPrefs { tray, badge };
  save(&app, prefs);
  crate::native::set_prefs(&app, prefs);
  prefs
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn defaults_are_on_and_a_partial_or_broken_file_keeps_them() {
    assert_eq!(parse(""), ShellPrefs { tray: true, badge: true });
    assert_eq!(parse("{\"tray\":false}"), ShellPrefs { tray: false, badge: true });
    assert_eq!(parse("{\"tray\":false,\"badge\":false}"), ShellPrefs { tray: false, badge: false });
    assert_eq!(parse("[1]"), ShellPrefs::default());
  }
}
