mod native;

use tauri::Manager;

/// The one console window (`tauri.conf.json`); events and commands are addressed to it.
pub const MAIN_WINDOW: &str = "main";

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    // Native notifications (driven from Rust: `native::desktop_notify`).
    .plugin(tauri_plugin_notification::init())
    .plugin(tauri_plugin_window_state::Builder::default().build())
    .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
      if let Some(w) = app.get_webview_window(MAIN_WINDOW) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
      }
    }))
    // Every menu and tray click (the tray's menu events reach the app-level handler too).
    .on_menu_event(|app, event| native::on_menu_event(app, event.id().as_ref()))
    .invoke_handler(tauri::generate_handler![
      native::desktop_menu_text,
      native::desktop_set_attention,
      native::desktop_notify,
      native::desktop_allow_notifications
    ])
    .setup(|app| {
      native::setup(app)?;
      if cfg!(debug_assertions) {
        app
          .handle()
          .plugin(tauri_plugin_log::Builder::default().level(log::LevelFilter::Info).build())?;
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}
