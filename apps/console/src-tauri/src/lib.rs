mod auth;
#[cfg(target_os = "macos")]
mod dock;
mod files;
mod kiosk;
mod links;
mod native;
mod printing;
mod shell;
mod startup;
mod telemetry;

use tauri::WebviewWindowBuilder;
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_log::{RotationStrategy, Target, TargetKind};

use kiosk::Kiosk;
use shell::Shell;

pub use shell::MAIN_WINDOW;

/// The updater's minisign PUBLIC key (not a secret), baked in at build time by the release
/// pipeline from `ACADEMORIX_UPDATER_PUBKEY`. A build without one (local, CI smoke) registers
/// no updater at all rather than one that can never verify a download.
fn updater_pubkey() -> Option<&'static str> {
  option_env!("ACADEMORIX_UPDATER_PUBKEY")
    .map(str::trim)
    .filter(|k| !k.is_empty())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let pubkey = updater_pubkey();
  // Rust-side error reports, with no personal data (ADR 0025); held for the whole run so a panic
  // is flushed on exit. Nothing starts in a build without a DSN.
  let _sentry = telemetry::init(&format!("console-desktop@{}", env!("CARGO_PKG_VERSION")));

  let mut builder = tauri::Builder::default()
    // Must be first: a second launch is handed to the running instance (and, with the
    // `deep-link` feature, any `academorix://` argument reaches `on_open_url` below).
    .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
      shell::focus_main(app);
    }))
    .plugin(
      tauri_plugin_log::Builder::new()
        .level(if cfg!(debug_assertions) {
          log::LevelFilter::Debug
        } else {
          log::LevelFilter::Info
        })
        .targets([
          Target::new(TargetKind::Stdout),
          Target::new(TargetKind::LogDir { file_name: None }),
        ])
        .rotation_strategy(RotationStrategy::KeepSome(5))
        .max_file_size(2_000_000)
        .build(),
    )
    // Position, size, maximised / fullscreen per window label, restored on the next launch.
    .plugin(tauri_plugin_window_state::Builder::default().build())
    .plugin(tauri_plugin_deep_link::init())
    // System-browser sign-in (`auth::auth_open_browser`) and realtime streams that send the bearer
    // `Authorization` header (`apps/console/src/lib/desktop-socket.ts`).
    .plugin(tauri_plugin_opener::init())
    .plugin(tauri_plugin_websocket::init())
    // Native notifications (driven from Rust: `native::desktop_notify`).
    .plugin(tauri_plugin_notification::init())
    // The save dialog for exports (driven from Rust: `files::desktop_save_file`).
    .plugin(tauri_plugin_dialog::init())
    // "Open at login" (off until the person turns it on; driven from Rust: `startup.rs`).
    .plugin(startup::plugin());

  if let Some(key) = pubkey {
    builder = builder.plugin(tauri_plugin_updater::Builder::new().pubkey(key).build());
  }

  builder
    .manage(Shell::default())
    .manage(auth::SessionCache::default())
    .manage(Kiosk::default())
    // Every menu and tray click (the tray's menu events reach the app-level handler too).
    .on_menu_event(|app, event| native::on_menu_event(app, event.id().as_ref()))
    .on_window_event(kiosk::on_window_event)
    .invoke_handler(tauri::generate_handler![
      shell::desktop_ready,
      shell::install_update,
      auth::auth_get_token,
      auth::auth_set_token,
      auth::auth_clear_token,
      auth::auth_open_browser,
      native::desktop_menu_text,
      native::desktop_set_menu_state,
      native::desktop_set_attention,
      native::desktop_notify,
      native::desktop_allow_notifications,
      kiosk::open_kiosk,
      kiosk::open_schedule_window,
      kiosk::set_kiosk_locked,
      kiosk::exit_kiosk,
      files::desktop_save_file,
      files::desktop_print,
      printing::desktop_printers,
      printing::desktop_print_silent,
      startup::desktop_open_at_login,
      startup::desktop_set_open_at_login
    ])
    .setup(move |app| {
      let handle = app.handle().clone();

      // The window is created here (`"create": false` in tauri.conf.json) so every navigation
      // passes `allow_navigation`. window-state restores it as it is built.
      let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == MAIN_WINDOW)
        .ok_or("the main window is missing from tauri.conf.json")?;
      let nav_handle = handle.clone();
      // The title is the product name the person sees ("Academorix", "Academorix Staging").
      let title = app.config().product_name.clone().unwrap_or_else(|| config.title.clone());
      WebviewWindowBuilder::from_config(&handle, config)?
        .title(title)
        .on_navigation(move |url| shell::allow_navigation(&nav_handle, url))
        .build()?;

      // Application menu, tray icon, Dock menu and badge state (managed `Native`).
      native::setup(app, pubkey.is_some())?;

      // Installed Windows / Linux builds register the scheme in the installer; development
      // runs and AppImages (no installer) register it themselves.
      #[cfg(any(windows, target_os = "linux"))]
      {
        if cfg!(debug_assertions) || std::env::var_os("APPIMAGE").is_some() {
          if let Err(e) = app.deep_link().register_all() {
            log::warn!("could not register the academorix:// scheme: {e}");
          }
        }
      }

      // The link that launched the app, then every later one.
      if let Ok(Some(urls)) = app.deep_link().get_current() {
        shell::open_urls(&handle, &urls);
      }
      let link_handle = handle.clone();
      app
        .deep_link()
        .on_open_url(move |event| shell::open_urls(&link_handle, &event.urls()));

      if pubkey.is_some() {
        shell::spawn_update_checks(handle);
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}
