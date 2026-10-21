/// App commands get their own permissions (`allow-auth-get-token`, …) so a capability grants each
/// one to a named window instead of every window being able to call every command (3D.4).
const APP_COMMANDS: &[&str] = &[
  "auth_get_token",
  "auth_set_token",
  "auth_clear_token",
  "auth_open_browser",
  // Silent printing to a named printer (3D.16): granted to `main` and the kiosk windows.
  "desktop_printers",
  "desktop_print_silent",
];

fn main() {
  tauri_build::try_build(
    tauri_build::Attributes::new()
      .app_manifest(tauri_build::AppManifest::new().commands(APP_COMMANDS)),
  )
  .expect("failed to run tauri-build");
}
