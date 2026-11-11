//! Native shell for the desktop console (backlog 3D.6): the application menu with its keyboard
//! shortcuts, the tray icon, the dock / taskbar badge and native notifications.
//!
//! Rust owns every native object; the webview never gets a plugin permission for them. It talks
//! to this module through one event and three commands (the ids and names are the contract with
//! `src/lib/desktop.ts`):
//!
//! * `desktop:menu` (payload: an item id) — a menu or tray item was chosen. Ids: `palette`,
//!   `search`, `new-athlete`, `preferences`, `shortcuts`, `help`, `sign-out`, `tray-approvals`.
//!   `tray-open` and the OS-owned items (quit, copy …) are handled here.
//! * `desktop_menu_text` — the page sends the translated label (and enabled flag) of every item
//!   it knows, because the menu is built before the page has loaded. It follows the language
//!   and the person's permissions (a role that can't register an athlete gets that item greyed).
//!   It also sends each item's accelerator from the console's one shortcut table
//!   (`src/components/platform/command-center/shortcuts.ts`, 3D.17); the defaults below are the
//!   same values (`scripts/shortcuts.test.mjs` checks they agree) so the menu is right before
//!   the page loads.
//!
//! Labels carry `&` mnemonics (Alt+F opens File on Windows); muda turns them into `_` on Linux
//! and drops them on macOS.
//! * `desktop_set_attention` — pending approvals: dock / taskbar badge, tray tooltip and title,
//!   the tray's approvals item.
//! * `desktop_notify` — a native notification (the page decides what and when; the text never
//!   carries a child's name, see the PII table in `AGENTS.md`). Shown only with OS permission.
//! * `desktop_allow_notifications` — asks the OS for that permission. The page calls it from a
//!   Preferences switch (a user action), never on launch.
use std::collections::HashMap;
use std::sync::{Mutex, MutexGuard};

use serde::Deserialize;
use tauri::image::Image;
use tauri::menu::{IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{TrayIcon, TrayIconBuilder};
use tauri::{AppHandle, Emitter, Manager, State, Wry};
use tauri_plugin_notification::{NotificationExt, PermissionState};

use crate::shell::focus_main;
use crate::MAIN_WINDOW;

const EVENT_MENU: &str = "desktop:menu";
const TRAY_ID: &str = "main";
const TRAY_OPEN: &str = "tray-open";
const TRAY_APPROVALS: &str = "tray-approvals";
const MAX_TITLE: usize = 120;
const MAX_BODY: usize = 240;
const MAX_LABEL: usize = 80;

/// Handles of the items the page may relabel or disable, by id.
#[derive(Default)]
struct Inner {
  items: HashMap<String, MenuItem<Wry>>,
  submenus: HashMap<String, Submenu<Wry>>,
  tray: Option<TrayIcon<Wry>>,
}

#[derive(Default)]
pub struct Native(Mutex<Inner>);

impl Native {
  fn lock(&self) -> MutexGuard<'_, Inner> {
    self.0.lock().unwrap_or_else(|e| e.into_inner())
  }
}

fn item(
  h: &AppHandle,
  inner: &mut Inner,
  id: &str,
  label: &str,
  accelerator: Option<&str>,
) -> tauri::Result<MenuItem<Wry>> {
  let it = MenuItem::with_id(h, id, label, true, accelerator)?;
  inner.items.insert(id.to_string(), it.clone());
  Ok(it)
}

fn sep(h: &AppHandle) -> tauri::Result<PredefinedMenuItem<Wry>> {
  PredefinedMenuItem::separator(h)
}

fn submenu(
  h: &AppHandle,
  inner: &mut Inner,
  id: &str,
  label: &str,
  items: &[&dyn IsMenuItem<Wry>],
) -> tauri::Result<Submenu<Wry>> {
  let s = Submenu::with_id_and_items(h, id, label, true, items)?;
  inner.submenus.insert(id.to_string(), s.clone());
  Ok(s)
}

/// The window menu. The first submenu is the application menu on macOS; elsewhere it carries
/// Preferences and Quit. Custom shortcuts: ⌘/Ctrl+K palette, ⇧+⌘/Ctrl+F search, ⌘/Ctrl+N new
/// athlete, ⌘/Ctrl+, preferences.
fn build_menu(h: &AppHandle, inner: &mut Inner) -> tauri::Result<Menu<Wry>> {
  let preferences = item(h, inner, "preferences", "&Preferences…", Some("CmdOrCtrl+,"))?;

  let app_menu = if cfg!(target_os = "macos") {
    submenu(
      h,
      inner,
      "menu-app",
      "Academorix",
      &[
        &PredefinedMenuItem::about(h, None, None)?,
        &sep(h)?,
        &preferences,
        &sep(h)?,
        &PredefinedMenuItem::services(h, None)?,
        &sep(h)?,
        &PredefinedMenuItem::hide(h, None)?,
        &PredefinedMenuItem::hide_others(h, None)?,
        &PredefinedMenuItem::show_all(h, None)?,
        &sep(h)?,
        &PredefinedMenuItem::quit(h, None)?,
      ],
    )?
  } else {
    submenu(
      h,
      inner,
      "menu-app",
      "Academorix",
      &[&preferences, &sep(h)?, &PredefinedMenuItem::quit(h, None)?],
    )?
  };

  let new_athlete = item(h, inner, "new-athlete", "&New Athlete", Some("CmdOrCtrl+N"))?;
  let sign_out = item(h, inner, "sign-out", "Sign &Out", None)?;
  let file = submenu(
    h,
    inner,
    "menu-file",
    "&File",
    &[
      &new_athlete,
      &sep(h)?,
      &sign_out,
      &sep(h)?,
      &PredefinedMenuItem::close_window(h, None)?,
    ],
  )?;

  let edit = submenu(
    h,
    inner,
    "menu-edit",
    "&Edit",
    &[
      &PredefinedMenuItem::undo(h, None)?,
      &PredefinedMenuItem::redo(h, None)?,
      &sep(h)?,
      &PredefinedMenuItem::cut(h, None)?,
      &PredefinedMenuItem::copy(h, None)?,
      &PredefinedMenuItem::paste(h, None)?,
      &PredefinedMenuItem::select_all(h, None)?,
    ],
  )?;

  let palette = item(h, inner, "palette", "&Command Palette", Some("CmdOrCtrl+K"))?;
  let search = item(h, inner, "search", "&Search", Some("CmdOrCtrl+Shift+F"))?;
  let approvals = item(h, inner, "tray-approvals-menu", "Approvals", None)?;
  approvals.set_enabled(false)?;
  let go = submenu(
    h,
    inner,
    "menu-go",
    "&Go",
    &[&palette, &search, &sep(h)?, &approvals],
  )?;

  let view = submenu(h, inner, "menu-view", "&View", &[&PredefinedMenuItem::fullscreen(h, None)?])?;

  let window = submenu(
    h,
    inner,
    "menu-window",
    "&Window",
    &[
      &PredefinedMenuItem::minimize(h, None)?,
      &PredefinedMenuItem::maximize(h, None)?,
    ],
  )?;

  let shortcuts = item(h, inner, "shortcuts", "&Keyboard Shortcuts", None)?;
  let help_item = item(h, inner, "help", "&Help", None)?;
  let help = submenu(h, inner, "menu-help", "&Help", &[&shortcuts, &help_item])?;

  Menu::with_items(h, &[&app_menu, &file, &edit, &go, &view, &window, &help])
}

/// The tray: open the window, jump to the approvals inbox, quit. A machine with no system tray
/// (some Linux desktops) just has no icon; the app works without it.
fn build_tray(h: &AppHandle, inner: &mut Inner) -> tauri::Result<TrayIcon<Wry>> {
  let open = item(h, inner, TRAY_OPEN, "Open Academorix", None)?;
  let approvals = item(h, inner, TRAY_APPROVALS, "Approvals", None)?;
  approvals.set_enabled(false)?;
  let quit = PredefinedMenuItem::quit(h, None)?;
  let menu = Menu::with_items(h, &[&open, &approvals, &PredefinedMenuItem::separator(h)?, &quit])?;

  let mut builder = TrayIconBuilder::with_id(TRAY_ID).tooltip("Academorix").menu(&menu);
  if let Some(icon) = h.default_window_icon() {
    builder = builder.icon(icon.clone());
  }
  builder.build(h)
}

/// Route a menu / tray click: the page gets it by event (the window is brought forward first,
/// a tray click may come while it is behind another app).
pub fn on_menu_event(app: &AppHandle, id: &str) {
  match id {
    TRAY_OPEN => focus_main(app),
    // The Go menu's twin of the tray's approvals item.
    "tray-approvals-menu" | TRAY_APPROVALS => {
      focus_main(app);
      let _ = app.emit_to(MAIN_WINDOW, EVENT_MENU, TRAY_APPROVALS);
    }
    // OS-owned items (quit, copy …) carry their own ids and are not ours to forward.
    "palette" | "search" | "new-athlete" | "preferences" | "shortcuts" | "help" | "sign-out" => {
      focus_main(app);
      let _ = app.emit_to(MAIN_WINDOW, EVENT_MENU, id);
    }
    _ => {}
  }
}

/// Build the menu and the tray; called once from `setup`.
pub fn setup(app: &tauri::App) -> tauri::Result<()> {
  let h = app.handle();
  let mut inner = Inner::default();
  let menu = build_menu(h, &mut inner)?;
  app.set_menu(menu)?;
  match build_tray(h, &mut inner) {
    Ok(tray) => inner.tray = Some(tray),
    Err(e) => log::warn!("no tray icon: {e}"),
  }
  app.manage(Native(Mutex::new(inner)));
  Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MenuEntry {
  id: String,
  label: Option<String>,
  enabled: Option<bool>,
  /// A Tauri accelerator (`CmdOrCtrl+Shift+F`).
  accelerator: Option<String>,
}

const MAX_ACCELERATOR: usize = 40;

/// Only what an accelerator can spell; anything else is dropped rather than parsed.
fn accelerator_ok(a: &str) -> bool {
  !a.is_empty()
    && a.len() <= MAX_ACCELERATOR
    && a.chars().all(|c| c.is_ascii_alphanumeric() || "+,./;'[]\\-=`".contains(c))
}

fn clean(s: &str, max: usize) -> String {
  s.chars().filter(|c| !c.is_control()).take(max).collect::<String>().trim().to_string()
}

/// Relabel / enable / re-key items. Unknown ids, empty labels and odd accelerators are ignored.
#[tauri::command]
pub fn desktop_menu_text(native: State<'_, Native>, entries: Vec<MenuEntry>) {
  let inner = native.lock();
  for e in entries {
    let label = e.label.as_deref().map(|l| clean(l, MAX_LABEL)).filter(|l| !l.is_empty());
    if let Some(it) = inner.items.get(&e.id) {
      if let Some(l) = &label {
        let _ = it.set_text(l);
      }
      if let Some(on) = e.enabled {
        let _ = it.set_enabled(on);
      }
      if let Some(a) = e.accelerator.as_deref().filter(|a| accelerator_ok(a)) {
        let _ = it.set_accelerator(Some(a));
      }
    } else if let (Some(s), Some(l)) = (inner.submenus.get(&e.id), &label) {
      let _ = s.set_text(l);
    }
  }
}

/// Windows has no badge count: the taskbar button gets a small dot instead (the tray tooltip
/// says how many). Drawn here so there is no extra asset to ship.
fn overlay_dot() -> Image<'static> {
  const SIZE: u32 = 32;
  let c = (SIZE as f32 - 1.0) / 2.0;
  let mut rgba = Vec::with_capacity((SIZE * SIZE * 4) as usize);
  for y in 0..SIZE {
    for x in 0..SIZE {
      let (dx, dy) = (x as f32 - c, y as f32 - c);
      if (dx * dx + dy * dy).sqrt() <= SIZE as f32 / 2.0 - 1.0 {
        rgba.extend_from_slice(&[0xD9, 0x2D, 0x20, 0xFF]);
      } else {
        rgba.extend_from_slice(&[0, 0, 0, 0]);
      }
    }
  }
  Image::new_owned(rgba, SIZE, SIZE)
}

/// Pending approvals for the signed-in person: `count` 0 clears everything.
///
/// * macOS / Linux: the dock / launcher badge. Windows: a dot on the taskbar button.
/// * Tray: tooltip (`tooltip`), the count as a title next to the icon where the OS draws one
///   (macOS), and the approvals item (`approvalsLabel`, enabled only with something waiting).
#[tauri::command]
pub fn desktop_set_attention(
  app: AppHandle,
  native: State<'_, Native>,
  count: u32,
  tooltip: String,
  approvals_label: String,
) {
  if let Some(w) = app.get_webview_window(MAIN_WINDOW) {
    let _ = w.set_badge_count(if count > 0 { Some(i64::from(count)) } else { None });
    // `set_overlay_icon` exists on Windows only, so this must be compiled out elsewhere.
    #[cfg(windows)]
    {
      let overlay = if count > 0 { Some(overlay_dot()) } else { None };
      let _ = w.set_overlay_icon(overlay);
    }
  }
  let inner = native.lock();
  if let Some(tray) = &inner.tray {
    let tip = clean(&tooltip, MAX_LABEL);
    let _ = tray.set_tooltip(Some(if tip.is_empty() { "Academorix" } else { tip.as_str() }));
    let title = if count > 0 { Some(count.to_string()) } else { None };
    let _ = tray.set_title(title);
  }
  for id in [TRAY_APPROVALS, "tray-approvals-menu"] {
    if let Some(it) = inner.items.get(id) {
      let label = clean(&approvals_label, MAX_LABEL);
      if !label.is_empty() {
        let _ = it.set_text(label);
      }
      let _ = it.set_enabled(count > 0);
    }
  }
}

/// Ask the OS for notification permission (a no-op where the OS grants it by default).
#[tauri::command]
pub fn desktop_allow_notifications(app: AppHandle) {
  let notifications = app.notification();
  if !matches!(notifications.permission_state(), Ok(PermissionState::Granted)) {
    let _ = notifications.request_permission();
  }
}

/// Show a native notification, only if the OS has granted permission (never asks).
#[tauri::command]
pub fn desktop_notify(app: AppHandle, title: String, body: String) {
  let title = clean(&title, MAX_TITLE);
  if title.is_empty() {
    return;
  }
  let notifications = app.notification();
  if !matches!(notifications.permission_state(), Ok(PermissionState::Granted)) {
    return;
  }
  let mut n = notifications.builder().title(title);
  let body = clean(&body, MAX_BODY);
  if !body.is_empty() {
    n = n.body(body);
  }
  if let Err(e) = n.show() {
    log::warn!("could not show a notification: {e}");
  }
}
