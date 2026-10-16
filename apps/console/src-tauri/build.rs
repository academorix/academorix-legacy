/// Every app command the webview may call is listed here: `tauri-build` turns each into an
/// `allow-<command>` permission and `capabilities/` grants it per window (least privilege: the
/// check-in station gets only what it needs). A command missing here is refused to every window.
const COMMANDS: &[&str] = &[
  // shell.rs
  "desktop_ready",
  "install_update",
  // native.rs
  "desktop_menu_text",
  "desktop_set_attention",
  "desktop_notify",
  "desktop_allow_notifications",
  // commands.rs
  "session_token_get",
  "session_token_set",
  "session_token_clear",
  "open_external",
  "save_file",
  "print_page",
  "open_kiosk_window",
  "close_kiosk_window",
  "kiosk_pin_status",
  "kiosk_pin_set",
  "kiosk_pin_verify",
  "kiosk_pin_clear",
];

fn main() {
  tauri_build::try_build(
    tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
  )
  .expect("failed to run tauri-build");
}
