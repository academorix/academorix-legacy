mod auth;

use tauri::Manager;
use tauri_plugin_deep_link::DeepLinkExt;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    // First: a second launch (Windows / Linux deliver a deep link as a new process's argument)
    // is forwarded to the running instance, whose deep-link handler below receives it (the
    // plugin's `deep-link` feature) — the sign-in callback must reach the window that asked.
    .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
      if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
      }
    }))
    .plugin(tauri_plugin_opener::init())
    .plugin(tauri_plugin_websocket::init())
    .plugin(tauri_plugin_deep_link::init())
    .manage(auth::SessionCache::default())
    .invoke_handler(tauri::generate_handler![
      auth::auth_get_token,
      auth::auth_set_token,
      auth::auth_clear_token,
      auth::auth_open_browser
    ])
    .setup(|app| {
      let handle = app.handle().clone();
      app.deep_link().on_open_url(move |event| {
        for url in event.urls() {
          // The sign-in callback is consumed here; any other link is routed in-app.
          auth::handle_url(&handle, &url);
        }
      });
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
