use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{Emitter, Manager};

/// The webview maps menu ids to actions in `src/lib/desktop.ts`; the ids are the contract.
const MENU_EVENT: &str = "desktop-menu";

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_notification::init())
    .plugin(tauri_plugin_window_state::Builder::default().build())
    .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
      if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.set_focus();
      }
    }))
    .on_menu_event(|app, event| {
      let _ = app.emit(MENU_EVENT, event.id().as_ref());
    })
    .setup(|app| {
      let h = app.handle();
      let item = |id: &str, label: &str, key: &str| MenuItem::with_id(h, id, label, true, Some(key));
      let go = Submenu::with_items(
        h,
        "Go",
        true,
        &[
          &item("palette", "Command Palette", "CmdOrCtrl+K")?,
          &item("search", "Search", "CmdOrCtrl+Shift+F")?,
          &item("new-athlete", "New Athlete", "CmdOrCtrl+N")?,
        ],
      )?;
      let edit = Submenu::with_items(
        h,
        "Edit",
        true,
        &[
          &PredefinedMenuItem::undo(h, None)?,
          &PredefinedMenuItem::redo(h, None)?,
          &PredefinedMenuItem::separator(h)?,
          &PredefinedMenuItem::cut(h, None)?,
          &PredefinedMenuItem::copy(h, None)?,
          &PredefinedMenuItem::paste(h, None)?,
          &PredefinedMenuItem::select_all(h, None)?,
        ],
      )?;
      let window = Submenu::with_items(
        h,
        "Window",
        true,
        &[&PredefinedMenuItem::minimize(h, None)?, &PredefinedMenuItem::close_window(h, None)?],
      )?;
      let app_menu = Submenu::with_items(
        h,
        "Academorix",
        true,
        &[
          &item("preferences", "Preferences…", "CmdOrCtrl+,")?,
          &PredefinedMenuItem::separator(h)?,
          &PredefinedMenuItem::quit(h, None)?,
        ],
      )?;
      app.set_menu(Menu::with_items(h, &[&app_menu, &edit, &go, &window])?)?;
      if cfg!(debug_assertions) {
        app.handle().plugin(tauri_plugin_log::Builder::default().level(log::LevelFilter::Info).build())?;
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}
