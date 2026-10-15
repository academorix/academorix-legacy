use tauri::{Emitter, Manager};
use tauri_plugin_deep_link::DeepLinkExt;

/// Desktop shell entry point (backlog 3D.3). `main.rs` only calls this.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    // Must be first: a second launch (or a deep link opened while running) focuses the
    // existing window and forwards the URL instead of starting another instance.
    .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
      if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
      }
      for arg in args.iter().filter(|a| a.starts_with("academorix://")) {
        let _ = app.emit("deep-link", arg.clone());
      }
    }))
    .plugin(tauri_plugin_window_state::Builder::default().build())
    .plugin(tauri_plugin_deep_link::init())
    // shortcut: updater is not registered yet, it needs the signing pubkey (3D.11, set by a human);
    // an empty pubkey in tauri.conf.json fails plugin setup at launch.
    .setup(|app| {
      let handle = app.handle().clone();
      app.deep_link().on_open_url(move |event| {
        // The webview router decides what the path means; only the academorix:// scheme is accepted.
        for url in event.urls().into_iter().filter(|u| u.scheme() == "academorix") {
          let _ = handle.emit("deep-link", url.to_string());
        }
      });
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}
