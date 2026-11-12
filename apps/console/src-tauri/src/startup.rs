//! "Open at login" (the welcome's last page). Off until the person turns it on.
//!
//! * macOS: the app itself is registered as a login item (`SMAppService.mainApp`, macOS 13+).
//!   System Settings → General → Login Items lists it under "Open at Login" with the app's own
//!   name and icon ("Academorix", "Academorix Staging"). Nothing is written to disk by us:
//!   turning it off unregisters it, and deleting the app removes the item. An earlier build
//!   installed a LaunchAgent instead, which macOS announced by the binary's name
//!   ("academorix-console can run in the background"); `tidy` removes that file at launch.
//! * Windows / Linux: `tauri-plugin-autostart` (a Run registry value / an autostart `.desktop`
//!   file, both named after the product and removed when turned off).
//!
//! Like every other native piece, it is driven from Rust; the page holds no plugin permission
//! and talks to the two commands below.
use tauri::AppHandle;

#[cfg(target_os = "macos")]
mod os {
  use smappservice_rs::{AppService, ServiceStatus, ServiceType};
  use tauri::{AppHandle, Manager};

  fn service() -> AppService {
    AppService::new(ServiceType::MainApp)
  }

  pub fn is_enabled(_app: &AppHandle) -> bool {
    service().status() == ServiceStatus::Enabled
  }

  pub fn set(_app: &AppHandle, enabled: bool) -> Result<(), String> {
    let service = service();
    let on = service.status() == ServiceStatus::Enabled;
    match (enabled, on) {
      (true, false) => service.register().map_err(|e| e.to_string()),
      (false, true) => service.unregister().map_err(|e| e.to_string()),
      _ => Ok(()),
    }
  }

  /// The LaunchAgent an earlier build wrote (`~/Library/LaunchAgents/<product name>.plist`).
  /// If it is there the person had turned "Open at login" on: remove the file and keep their
  /// choice as a proper login item.
  pub fn tidy(app: &AppHandle) {
    let Ok(home) = app.path().home_dir() else { return };
    let name = app.config().product_name.clone().unwrap_or_else(|| app.package_info().name.clone());
    let legacy = home.join("Library/LaunchAgents").join(format!("{name}.plist"));
    if !legacy.exists() {
      return;
    }
    match std::fs::remove_file(&legacy) {
      Ok(()) => {
        if let Err(e) = set(app, true) {
          log::warn!("could not move Open at login to a login item: {e}");
        }
      }
      Err(e) => log::warn!("could not remove the old launch agent: {e}"),
    }
  }
}

#[cfg(not(target_os = "macos"))]
mod os {
  use tauri::AppHandle;
  use tauri_plugin_autostart::ManagerExt;

  pub fn is_enabled(app: &AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
  }

  pub fn set(app: &AppHandle, enabled: bool) -> Result<(), String> {
    let launcher = app.autolaunch();
    let done = if enabled { launcher.enable() } else { launcher.disable() };
    done.map_err(|e| e.to_string())
  }

  pub fn tidy(_app: &AppHandle) {}
}

/// Whether the app opens when the person logs in (the tray's tick and the welcome's switch).
pub fn is_enabled(app: &AppHandle) -> bool {
  os::is_enabled(app)
}

pub fn set(app: &AppHandle, enabled: bool) -> Result<(), String> {
  os::set(app, enabled)
}

/// Clean up what an earlier build left (macOS only); called once from `setup`.
pub fn tidy(app: &AppHandle) {
  os::tidy(app);
}

/// Whether the app is set to open when the person logs in to this computer.
#[tauri::command]
pub fn desktop_open_at_login(app: AppHandle) -> bool {
  os::is_enabled(&app)
}

/// What `desktop_set_open_at_login` answers: the state afterwards, and whether the OS refused
/// the change (for example an unsigned local build on macOS), so the page can say so.
#[derive(serde::Serialize)]
pub struct LoginItem {
  enabled: bool,
  failed: bool,
}

/// Turn "Open at login" on or off.
#[tauri::command]
pub fn desktop_set_open_at_login(app: AppHandle, enabled: bool) -> LoginItem {
  let failed = match os::set(&app, enabled) {
    Ok(()) => false,
    Err(e) => {
      log::warn!("could not change Open at login: {e}");
      true
    }
  };
  let now = os::is_enabled(&app);
  // The tray's "Open at login" tick follows.
  crate::native::refresh(&app);
  LoginItem { enabled: now, failed: failed || now != enabled }
}
