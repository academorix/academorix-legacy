use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

/// Opens (or focuses) a console window on `path`; the label picks its capability file.
fn open_window(app: &AppHandle, label: &str, path: &str, fullscreen: bool) -> Result<(), String> {
  if let Some(w) = app.get_webview_window(label) {
    return w.set_focus().map_err(|e| e.to_string());
  }
  WebviewWindowBuilder::new(app, label, WebviewUrl::App(path.into()))
    .title("Academorix Console")
    .fullscreen(fullscreen)
    .build()
    .map(|_| ())
    .map_err(|e| e.to_string())
}

/// Fullscreen check-in station (front desk).
#[tauri::command]
fn open_kiosk(app: AppHandle) -> Result<(), String> {
  open_window(&app, "kiosk", "front-desk?kiosk=1", true)
}

/// The schedule in its own window beside the front desk.
#[tauri::command]
fn open_schedule_window(app: AppHandle) -> Result<(), String> {
  open_window(&app, "schedule", "schedule", false)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .invoke_handler(tauri::generate_handler![open_kiosk, open_schedule_window])
    .setup(|app| {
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
