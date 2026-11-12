/// App commands get their own permissions (`allow-auth-get-token`, …) so a capability grants each
/// one to a named window instead of every window being able to call every command (3D.4).
const APP_COMMANDS: &[&str] = &[
  "auth_get_token",
  "auth_set_token",
  "auth_clear_token",
  "auth_open_browser",
  // The "session to be ended" marker next to the token (`main` only).
  "auth_set_ending",
  "auth_is_ending",
  // The live streams' WebSocket, to the API only, with the token added by the shell (`main`).
  "live_connect",
  "live_send",
  "live_close",
  // Silent printing to a named printer (3D.16): granted to `main` and the kiosk windows.
  "desktop_printers",
  "desktop_print_silent",
  // Once any command is listed here, Tauri refuses every app command a capability does not
  // grant, so the rest of the shell's commands are listed too (and granted per window in
  // `capabilities/`): links and updates, the menus, badge and notifications, the extra
  // windows, save / print, and "Open at login".
  "desktop_ready",
  "install_update",
  "desktop_menu_text",
  "desktop_set_menu_state",
  "desktop_set_typing",
  "desktop_set_attention",
  "desktop_notify",
  "desktop_allow_notifications",
  "desktop_notification_state",
  "desktop_open_notification_settings",
  "open_kiosk",
  "open_schedule_window",
  "set_kiosk_locked",
  "exit_kiosk",
  "desktop_save_file",
  "desktop_print",
  "desktop_open_at_login",
  "desktop_set_open_at_login",
  "desktop_welcome_done",
  "desktop_log_opening",
  "desktop_shell_prefs",
  "desktop_set_shell_prefs",
  "desktop_set_theme",
];

fn main() {
  tauri_build::try_build(
    tauri_build::Attributes::new()
      .app_manifest(tauri_build::AppManifest::new().commands(APP_COMMANDS)),
  )
  .expect("failed to run tauri-build");
}
