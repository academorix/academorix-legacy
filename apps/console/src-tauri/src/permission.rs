//! Notification permission, asked properly.
//!
//! `tauri-plugin-notification` never asks on a desktop: its `request_permission` and
//! `permission_state` answer "granted" without talking to the OS, and macOS would only show
//! its prompt when a first notification is delivered. So the welcome's "Turn on notifications"
//! button did nothing visible. On macOS this module asks the system itself
//! (`UNUserNotificationCenter`): the prompt appears when the person presses the button, and the
//! answer is the real one.
//!
//! macOS will not prompt in three cases, and the page is told which so it can say so honestly:
//! the person already answered for this app (`denied` or `granted`), or the system refuses to
//! register the app at all (`unavailable`: an unsigned local build, or the binary run outside
//! its `.app`). `desktop_open_notification_settings` then opens the right System Settings pane.
//! Windows and Linux need no permission (`granted`).
use serde::Serialize;
use tauri::AppHandle;

#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Permission {
  /// Notifications are allowed.
  Granted,
  /// The person said no (now or earlier); only System Settings can change it.
  Denied,
  /// The OS would not ask (see the module comment).
  Unavailable,
}

/// What the OS says right now, without asking (the welcome reads it on every page entry and
/// whenever the window regains the focus, because the person can change it in System Settings).
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Current {
  Granted,
  Denied,
  /// Not asked yet: the prompt can still be shown.
  Prompt,
  /// The OS cannot say (the binary run outside its `.app`).
  Unavailable,
}

#[cfg(target_os = "macos")]
mod macos {
  use std::ptr::NonNull;
  use std::sync::mpsc;
  use std::time::Duration;

  use block2::RcBlock;
  use objc2::runtime::Bool;
  use objc2_foundation::{NSBundle, NSError};
  use objc2_user_notifications::{
    UNAuthorizationOptions, UNAuthorizationStatus, UNNotificationSettings,
    UNUserNotificationCenter,
  };

  use super::{Current, Permission};

  /// The settings read answers at once; the prompt waits for the person.
  const SETTINGS_TIMEOUT: Duration = Duration::from_secs(5);
  const PROMPT_TIMEOUT: Duration = Duration::from_secs(300);

  /// `UNUserNotificationCenter` raises an exception in a process that is not an app bundle
  /// (`cargo run`, a test binary), so it is only touched when there is a bundle identifier.
  fn bundled() -> bool {
    NSBundle::mainBundle().bundleIdentifier().is_some()
  }

  fn status(center: &UNUserNotificationCenter) -> Option<UNAuthorizationStatus> {
    let (tx, rx) = mpsc::channel();
    // Called once, on a queue of the system's choosing; the value is copied out.
    let done = RcBlock::new(move |settings: NonNull<UNNotificationSettings>| {
      // SAFETY: the system passes a valid settings object for the length of the call.
      let _ = tx.send(unsafe { settings.as_ref() }.authorizationStatus().0);
    });
    center.getNotificationSettingsWithCompletionHandler(&done);
    rx.recv_timeout(SETTINGS_TIMEOUT).ok().map(UNAuthorizationStatus)
  }

  /// What the system has on record; never prompts.
  pub fn current() -> Current {
    if !bundled() {
      return Current::Unavailable;
    }
    match status(&UNUserNotificationCenter::currentNotificationCenter()) {
      Some(UNAuthorizationStatus::Authorized | UNAuthorizationStatus::Provisional) => {
        Current::Granted
      }
      Some(UNAuthorizationStatus::Denied) => Current::Denied,
      Some(_) => Current::Prompt,
      None => Current::Unavailable,
    }
  }

  /// Blocks until the person answers the prompt (or it cannot be shown). Call off the main
  /// thread.
  pub fn request() -> Permission {
    if !bundled() {
      return Permission::Unavailable;
    }
    let center = UNUserNotificationCenter::currentNotificationCenter();
    match status(&center) {
      Some(UNAuthorizationStatus::Authorized | UNAuthorizationStatus::Provisional) => {
        return Permission::Granted
      }
      Some(UNAuthorizationStatus::Denied) => return Permission::Denied,
      Some(_) => {}
      None => return Permission::Unavailable,
    }
    let (tx, rx) = mpsc::channel();
    let done = RcBlock::new(move |granted: Bool, error: *mut NSError| {
      // An error means the system refused to ask (for example an unsigned build).
      let _ = tx.send(if granted.as_bool() {
        Permission::Granted
      } else if error.is_null() {
        Permission::Denied
      } else {
        Permission::Unavailable
      });
    });
    let options =
      UNAuthorizationOptions::Alert | UNAuthorizationOptions::Sound | UNAuthorizationOptions::Badge;
    center.requestAuthorizationWithOptions_completionHandler(options, &done);
    rx.recv_timeout(PROMPT_TIMEOUT).unwrap_or(Permission::Unavailable)
  }

  pub const SETTINGS_URL: &str = "x-apple.systempreferences:com.apple.Notifications-Settings.extension";
}

/// Ask the OS to allow notifications (macOS shows its prompt the first time). The page calls
/// it from a button, never on launch. Answers what the OS said.
#[tauri::command]
pub async fn desktop_allow_notifications() -> Permission {
  #[cfg(target_os = "macos")]
  {
    tauri::async_runtime::spawn_blocking(macos::request)
      .await
      .unwrap_or(Permission::Unavailable)
  }
  #[cfg(not(target_os = "macos"))]
  {
    Permission::Granted
  }
}

/// The notification permission as the OS has it now; never asks.
#[tauri::command]
pub async fn desktop_notification_state() -> Current {
  #[cfg(target_os = "macos")]
  {
    tauri::async_runtime::spawn_blocking(macos::current).await.unwrap_or(Current::Unavailable)
  }
  #[cfg(not(target_os = "macos"))]
  {
    Current::Granted
  }
}

/// Open the OS's notification settings (the fallback when the OS will not prompt).
#[tauri::command]
pub fn desktop_open_notification_settings(app: AppHandle) -> Result<(), String> {
  #[cfg(target_os = "macos")]
  let url = macos::SETTINGS_URL;
  #[cfg(windows)]
  let url = "ms-settings:notifications";
  #[cfg(not(any(target_os = "macos", windows)))]
  let url = "";
  if url.is_empty() {
    return Err("no notification settings on this system".into());
  }
  tauri_plugin_opener::OpenerExt::opener(&app)
    .open_url(url, None::<&str>)
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn the_page_reads_plain_words() {
    assert_eq!(serde_json::to_string(&Permission::Granted).unwrap(), "\"granted\"");
    assert_eq!(serde_json::to_string(&Permission::Unavailable).unwrap(), "\"unavailable\"");
  }

  /// A test binary is not an app bundle: the system is never asked, and nothing raises.
  #[cfg(target_os = "macos")]
  #[test]
  fn outside_an_app_bundle_the_answer_is_unavailable() {
    assert_eq!(macos::request(), Permission::Unavailable);
    assert_eq!(macos::current(), Current::Unavailable);
  }
}
