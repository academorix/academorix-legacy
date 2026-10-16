//! Desktop shell entry point (backlog 3D, docs/adr/0021). `main.rs` only calls `run`.
//!
//! The shell is deliberately thin: the console is the web app; Rust adds what a webview can't do
//! safely itself (OS keychain, native dialogs and printing, menu, tray, badge, notifications,
//! single instance, deep links, updates). Every command is allow-listed per window.

mod commands;
mod keychain;
mod menu;
mod telemetry;

use tauri::{Emitter, Manager};
use tauri_plugin_deep_link::DeepLinkExt;

use commands::PendingLinks;

/// Event the console listens to for `academorix://…` links (already filtered to our scheme).
const DEEP_LINK_EVENT: &str = "deep-link";

fn forward_link(app: &tauri::AppHandle, url: &str) {
  menu::show_main(app);
  let live = app.state::<PendingLinks>().offer(url);
  if live {
    let _ = app.emit_to("main", DEEP_LINK_EVENT, url.to_string());
  }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let version = env!("CARGO_PKG_VERSION");
  // Held for the whole run so Rust-side errors are flushed on exit.
  let _sentry = telemetry::init(&format!("console-desktop@{version}"));

  let mut builder = tauri::Builder::default()
    // Must be first: a second launch focuses the running window. With the plugin's `deep-link`
    // feature, a link that started the second instance reaches `on_open_url` below.
    .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
      menu::show_main(app);
    }))
    .plugin(tauri_plugin_log::Builder::new().level(log::LevelFilter::Info).build())
    .plugin(tauri_plugin_window_state::Builder::default().build())
    .plugin(tauri_plugin_deep_link::init())
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_notification::init())
    .plugin(tauri_plugin_opener::init());

  // The updater verifies every download against a public key baked in by CI; without one
  // (a local build) it isn't registered, and the update commands answer "not set up".
  if let Some(key) = commands::UPDATER_PUBKEY.filter(|_| commands::updates_configured()) {
    builder = builder.plugin(tauri_plugin_updater::Builder::new().pubkey(key.trim()).build());
  }

  builder
    .manage(PendingLinks::default())
    .menu(|app| menu::build(app))
    .on_menu_event(|app, event| menu::on_menu_event(app, event.id().as_ref()))
    .setup(|app| {
      let handle = app.handle().clone();
      app.deep_link().on_open_url(move |event| {
        // Only our scheme, and nothing but the URL string crosses: the console parses it.
        for url in event.urls().into_iter().filter(|u| u.scheme() == "academorix") {
          forward_link(&handle, url.as_str());
        }
      });
      // Debug runs aren't installed, so the OS doesn't know the scheme yet.
      #[cfg(any(target_os = "linux", all(debug_assertions, windows)))]
      {
        let _ = app.deep_link().register_all();
      }
      menu::build_tray(app.handle())?;
      Ok(())
    })
    .invoke_handler(tauri::generate_handler![
      commands::app_version,
      commands::session_token_get,
      commands::session_token_set,
      commands::session_token_clear,
      commands::take_pending_deep_links,
      commands::open_external,
      commands::save_file,
      commands::print_page,
      commands::set_pending_badge,
      commands::notify_pending,
      commands::open_kiosk_window,
      commands::close_kiosk_window,
      commands::check_for_update,
      commands::install_update,
    ])
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}
