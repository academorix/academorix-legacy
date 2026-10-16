//! The app menu, its shortcuts and the tray. A menu item does not act by itself: it emits
//! `menu` with the item id to the main window, and the console maps the id to what it means
//! (command palette, new athlete, search, preferences…). Same code path as the web shortcuts.

#[allow(unused_imports)]
use tauri::{
  menu::{Menu, MenuBuilder, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder},
  tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
  AppHandle, Emitter, Manager, Wry,
};

/// Ids the console understands (`apps/console/src/lib/desktop/menu-actions.ts`).
pub const MENU_EVENT: &str = "menu";

fn item(app: &AppHandle, id: &str, text: &str, accel: Option<&str>) -> tauri::Result<tauri::menu::MenuItem<Wry>> {
  let b = MenuItemBuilder::with_id(id, text);
  match accel {
    Some(a) => b.accelerator(a).build(app),
    None => b.build(app),
  }
}

pub fn build(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
  let file = SubmenuBuilder::new(app, "File")
    .item(&item(app, "new-athlete", "New athlete", Some("CmdOrCtrl+N"))?)
    .item(&item(app, "open-kiosk", "Front-desk check-in station", Some("CmdOrCtrl+Shift+K"))?)
    .separator()
    .item(&item(app, "print", "Print…", Some("CmdOrCtrl+P"))?)
    .separator()
    .close_window()
    .build()?;
  let edit = SubmenuBuilder::new(app, "Edit")
    .undo()
    .redo()
    .separator()
    .cut()
    .copy()
    .paste()
    .select_all()
    .build()?;
  let go = SubmenuBuilder::new(app, "Go")
    .item(&item(app, "palette", "Command palette", Some("CmdOrCtrl+K"))?)
    .item(&item(app, "search", "Search", Some("CmdOrCtrl+F"))?)
    .item(&item(app, "approvals", "Approvals", Some("CmdOrCtrl+Shift+A"))?)
    .item(&item(app, "shortcuts", "Keyboard shortcuts", None)?)
    .build()?;
  let window = SubmenuBuilder::new(app, "Window")
    .minimize()
    .maximize()
    .separator()
    .fullscreen()
    .build()?;
  let help = SubmenuBuilder::new(app, "Help")
    .item(&item(app, "check-update", "Check for updates…", None)?)
    .build()?;

  let mut menu = MenuBuilder::new(app);
  #[cfg(target_os = "macos")]
  {
    let app_menu = SubmenuBuilder::new(app, "Academorix")
      .about(None)
      .separator()
      .item(&item(app, "preferences", "Preferences…", Some("CmdOrCtrl+,"))?)
      .separator()
      .services()
      .separator()
      .hide()
      .hide_others()
      .show_all()
      .separator()
      .quit()
      .build()?;
    menu = menu.item(&app_menu);
  }
  #[cfg(not(target_os = "macos"))]
  {
    // Windows / Linux: Preferences and Quit live under File.
    let file = SubmenuBuilder::new(app, "File")
      .item(&item(app, "new-athlete", "New athlete", Some("CmdOrCtrl+N"))?)
      .item(&item(app, "open-kiosk", "Front-desk check-in station", Some("CmdOrCtrl+Shift+K"))?)
      .separator()
      .item(&item(app, "print", "Print…", Some("CmdOrCtrl+P"))?)
      .item(&item(app, "preferences", "Preferences…", Some("CmdOrCtrl+,"))?)
      .separator()
      .item(&PredefinedMenuItem::quit(app, None)?)
      .build()?;
    return menu.item(&file).item(&edit).item(&go).item(&window).item(&help).build();
  }
  #[cfg(target_os = "macos")]
  {
    menu.item(&file).item(&edit).item(&go).item(&window).item(&help).build()
  }
}

/// Forward every menu click to the main window.
pub fn on_menu_event(app: &AppHandle, id: &str) {
  match id {
    // Handled natively: the console has no say in these.
    "print" => {
      if let Some(w) = app.get_webview_window("main") {
        let _ = w.print();
      }
    }
    other => {
      if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
      }
      let _ = app.emit_to("main", MENU_EVENT, other.to_string());
    }
  }
}

/// A tray icon: click to bring the window back; the menu offers Show and Quit. The pending count
/// shows as the tooltip (and the dock / launcher badge, see `set_pending_badge`).
pub fn build_tray(app: &AppHandle) -> tauri::Result<()> {
  let show = item(app, "tray-show", "Open Academorix", None)?;
  let approvals = item(app, "approvals", "Approvals", None)?;
  let quit = PredefinedMenuItem::quit(app, Some("Quit Academorix"))?;
  let menu = MenuBuilder::new(app).item(&show).item(&approvals).separator().item(&quit).build()?;
  let mut tray = TrayIconBuilder::with_id("main")
    .tooltip("Academorix")
    .menu(&menu)
    .show_menu_on_left_click(false)
    .on_menu_event(|app, event| {
      let id = event.id().as_ref();
      if id == "tray-show" {
        show_main(app);
      } else {
        on_menu_event(app, id);
      }
    })
    .on_tray_icon_event(|tray, event| {
      if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
        show_main(tray.app_handle());
      }
    });
  if let Some(icon) = app.default_window_icon() {
    tray = tray.icon(icon.clone());
  }
  tray.build(app)?;
  Ok(())
}

pub fn show_main(app: &AppHandle) {
  if let Some(w) = app.get_webview_window("main") {
    let _ = w.unminimize();
    let _ = w.show();
    let _ = w.set_focus();
  }
}
