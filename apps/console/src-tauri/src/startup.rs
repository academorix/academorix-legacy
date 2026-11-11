//! "Open at login" (the welcome's last page and Preferences). Off until the person turns it on.
//!
//! `tauri-plugin-autostart` registers the app with the OS: a LaunchAgent on macOS (no
//! permission prompt, unlike the AppleScript login-item route), the Run registry key on
//! Windows, an autostart `.desktop` file on Linux. Like every other plugin here it is driven
//! from Rust; the page holds no permission for it and talks to these two commands.
use tauri::plugin::TauriPlugin;
use tauri::{AppHandle, Wry};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};

pub fn plugin() -> TauriPlugin<Wry> {
  tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None::<Vec<&str>>)
}

/// Whether the app is set to open when the person logs in to this computer.
#[tauri::command]
pub fn desktop_open_at_login(app: AppHandle) -> bool {
  app.autolaunch().is_enabled().unwrap_or(false)
}

/// Turn "Open at login" on or off. Answers the state afterwards.
#[tauri::command]
pub fn desktop_set_open_at_login(app: AppHandle, enabled: bool) -> Result<bool, String> {
  let launcher = app.autolaunch();
  let done = if enabled { launcher.enable() } else { launcher.disable() };
  done.map_err(|e| e.to_string())?;
  Ok(launcher.is_enabled().unwrap_or(enabled))
}
