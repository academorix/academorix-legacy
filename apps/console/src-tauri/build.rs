/// Every command the webview may call is listed here: `tauri-build` turns each into an
/// `allow-<command>` permission, and `capabilities/` grants it per window (least privilege).
const COMMANDS: &[&str] = &[
  "app_version",
  "session_token_get",
  "session_token_set",
  "session_token_clear",
  "open_external",
  "save_file",
  "print_page",
  "set_pending_badge",
  "notify_pending",
  "open_kiosk_window",
  "close_kiosk_window",
  "take_pending_deep_links",
  "check_for_update",
  "install_update",
];

fn main() {
  tauri_build::try_build(
    tauri_build::Attributes::new()
      .app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
  )
  .expect("failed to run tauri-build");
}
