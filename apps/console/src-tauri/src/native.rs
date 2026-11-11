//! Native shell for the desktop console (backlog 3D.6): the application menu with its keyboard
//! shortcuts, the tray icon, the macOS Dock menu, the dock / taskbar badge and native
//! notifications.
//!
//! Rust owns every native object; the webview never gets a plugin permission for them. It talks
//! to this module through one event and a few commands (the ids and names are the contract with
//! `src/lib/desktop.ts`):
//!
//! * `desktop:menu` (payload: an item id) — a menu, tray or Dock item the page must act on was
//!   chosen. Ids: every row of `PAGE_ITEMS` below, `tray-approvals`, and `academy:<id>` (switch
//!   academy; the id is only a hint the server checks against the person's memberships).
//!   Everything else (`SHELL_ITEMS`, `tray-open`, the OS-owned items) is handled here.
//! * `desktop_menu_text` — the page sends the translated label of every item it knows, because
//!   the menus are built before the page has loaded, and each item's accelerator from the
//!   console's one shortcut table (`src/components/platform/command-center/shortcuts.ts`,
//!   3D.17). The defaults in `PAGE_ITEMS` are the same values (`scripts/shortcuts.test.mjs`
//!   checks they agree) so the menu is right before the page loads.
//! * `desktop_set_menu_state` — the menus follow the session. The page says whether someone is
//!   signed in, which optional items the server's answers allow for this person (`enabled`:
//!   `new-athlete`, `today`, `reception`, `kiosk`, `schedule-window`, `approvals`), and the academies they can
//!   switch between. Signed out, nothing that needs a session is offered: no New Athlete, no
//!   Sign Out, no Go menu, no Preferences. The shell never decides a permission itself; an item
//!   the page did not enable is simply not built.
//! * `desktop_set_attention` — pending approvals: dock / taskbar badge, tray tooltip and title,
//!   the approvals items.
//! * `desktop_notify` — a native notification (the page decides what and when; the text never
//!   carries a child's name, see the PII table in `AGENTS.md`). Shown only with OS permission.
//! * `desktop_allow_notifications` — asks the OS for that permission. The page calls it from a
//!   button (the welcome's notifications page, a Preferences switch), never on launch.
//!
//! The window menu, the tray menu and the Dock menu are rebuilt from one `Inner` whenever it
//! changes, so the three can never disagree. Labels carry `&` mnemonics (Alt+F opens File on
//! Windows); muda turns them into `_` on Linux and drops them on macOS.
use std::collections::{HashMap, HashSet};
use std::sync::{Mutex, MutexGuard};

use serde::Deserialize;
#[cfg(any(windows, target_os = "macos"))]
use tauri::image::Image;
use tauri::menu::{AboutMetadata, IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{TrayIcon, TrayIconBuilder};
use tauri::{AppHandle, Emitter, Manager, State, Wry};
use tauri_plugin_notification::{NotificationExt, PermissionState};

use crate::shell::focus_main;
use crate::{kiosk, shell, MAIN_WINDOW};

const EVENT_MENU: &str = "desktop:menu";
const TRAY_ID: &str = "main";
const TRAY_OPEN: &str = "tray-open";
const TRAY_APPROVALS: &str = "tray-approvals";
/// The Go menu's twin of the tray's approvals item (two native items can't share an id).
const MENU_APPROVALS: &str = "tray-approvals-menu";
/// Prefix of a "switch to this academy" item; the rest is the academy's id.
const ACADEMY_PREFIX: &str = "academy:";
const MAX_TITLE: usize = 120;
const MAX_BODY: usize = 240;
const MAX_LABEL: usize = 80;
const MAX_ID: usize = 80;
const MAX_ACADEMIES: usize = 12;
const MAX_ACCELERATOR: usize = 40;
const ZOOM_STEP: f64 = 0.1;
const ZOOM_MIN: f64 = 0.5;
const ZOOM_MAX: f64 = 2.0;

/// Items the page acts on: `(id, default label, default accelerator)`. The accelerators are the
/// console's shortcut table; the page re-sends both in the person's language.
// shortcuts:begin (scripts/shortcuts.test.mjs reads the rows between these markers)
const PAGE_ITEMS: &[(&str, &str, Option<&str>)] = &[
  ("palette", "Open the &command centre", Some("CmdOrCtrl+K")),
  ("search", "&Search", Some("CmdOrCtrl+Shift+F")),
  ("new-athlete", "&Register an athlete", Some("CmdOrCtrl+N")),
  ("assistant", "Ask the &assistant", Some("CmdOrCtrl+J")),
  ("toggle-sidebar", "Collapse or expand the &sidebar", Some("CmdOrCtrl+B")),
  ("preferences", "&Preferences…", Some("CmdOrCtrl+,")),
  ("today", "&Today's schedule", None),
  ("reception", "&Reception", None),
  ("shortcuts", "&Keyboard shortcuts", None),
  ("help", "&Help centre", None),
  ("sign-out", "Sign &out", None),
];
// shortcuts:end

/// Items this module runs itself (the page never hears of them). Their chords are the ones
/// every browser and Mac app uses, and are outside the console's shortcut table.
const SHELL_ITEMS: &[(&str, &str, Option<&str>)] = &[
  ("reload", "&Reload", Some("CmdOrCtrl+R")),
  ("zoom-reset", "&Actual size", Some("CmdOrCtrl+0")),
  ("zoom-in", "Zoom &in", Some("CmdOrCtrl+=")),
  ("zoom-out", "Zoom &out", Some("CmdOrCtrl+-")),
  ("kiosk", "Open &check-in station", None),
  ("schedule-window", "Open schedule in a new &window", None),
  ("check-updates", "Check for &updates…", None),
  (TRAY_OPEN, "Open Academorix", None),
  (TRAY_APPROVALS, "Approvals", None),
  (MENU_APPROVALS, "Approvals", None),
];

/// What the page last said about the session.
#[derive(Default, Clone, PartialEq, Eq)]
struct MenuState {
  signed_in: bool,
  /// Optional items the server's answers allow for this person.
  enabled: HashSet<String>,
  academies: Vec<Academy>,
}

#[derive(Clone, PartialEq, Eq, Deserialize)]
pub struct Academy {
  id: String,
  label: String,
  #[serde(default)]
  current: bool,
}

struct Inner {
  /// The product name the person sees ("Academorix", "Academorix Staging").
  name: String,
  /// Whether this build has an updater (`ACADEMORIX_UPDATER_PUBKEY`).
  updater: bool,
  labels: HashMap<String, String>,
  accelerators: HashMap<String, String>,
  state: MenuState,
  approvals: u32,
  zoom: f64,
  tray: Option<TrayIcon<Wry>>,
}

pub struct Native(Mutex<Inner>);

impl Native {
  fn lock(&self) -> MutexGuard<'_, Inner> {
    self.0.lock().unwrap_or_else(|e| e.into_inner())
  }
}

fn default_of(id: &str) -> Option<&'static (&'static str, &'static str, Option<&'static str>)> {
  PAGE_ITEMS.iter().chain(SHELL_ITEMS).find(|(i, ..)| *i == id)
}

impl Inner {
  /// The page's label for `id`, else `fallback`.
  fn text(&self, id: &str, fallback: &str) -> String {
    self.labels.get(id).cloned().unwrap_or_else(|| fallback.to_string())
  }

  /// A translated label for an OS-owned item, when the page sent one (else the OS names it).
  fn os(&self, id: &str) -> Option<&str> {
    self.labels.get(id).map(String::as_str)
  }

  fn allows(&self, id: &str) -> bool {
    self.state.signed_in && self.state.enabled.contains(id)
  }

  /// One of our own items, labelled and keyed from the tables above (or the page's values).
  fn item(&self, h: &AppHandle, id: &str) -> tauri::Result<MenuItem<Wry>> {
    let (_, label, accelerator) = default_of(id).copied().unwrap_or((id, id, None));
    let accelerator = self.accelerators.get(id).map(String::as_str).or(accelerator);
    MenuItem::with_id(h, id, self.text(id, label), true, accelerator)
  }

  /// The same item for the tray and the Dock, where a key hint has no meaning.
  fn plain(&self, h: &AppHandle, id: &str, menu_id: &str) -> tauri::Result<MenuItem<Wry>> {
    let (_, label, _) = default_of(id).copied().unwrap_or((id, id, None));
    MenuItem::with_id(h, menu_id, strip_mnemonic(&self.text(id, label)), true, None::<&str>)
  }

  fn approvals_item(&self, h: &AppHandle, id: &str) -> tauri::Result<MenuItem<Wry>> {
    MenuItem::with_id(h, id, self.text(id, "Approvals"), self.approvals > 0, None::<&str>)
  }
}

fn strip_mnemonic(label: &str) -> String {
  label.replace('&', "")
}

/// A menu's rows, built in order: separators never lead, trail or double up, so a section
/// that is not offered leaves no gap.
#[derive(Default)]
struct Rows(Vec<Box<dyn IsMenuItem<Wry>>>, Vec<bool>);

impl Rows {
  fn add(&mut self, item: impl IsMenuItem<Wry> + 'static) {
    self.0.push(Box::new(item));
    self.1.push(false);
  }

  fn sep(&mut self, h: &AppHandle) -> tauri::Result<()> {
    if matches!(self.1.last(), Some(false)) {
      self.0.push(Box::new(PredefinedMenuItem::separator(h)?));
      self.1.push(true);
    }
    Ok(())
  }

  fn is_empty(&self) -> bool {
    self.0.is_empty()
  }

  fn refs(&mut self) -> Vec<&dyn IsMenuItem<Wry>> {
    if matches!(self.1.last(), Some(true)) {
      self.0.pop();
      self.1.pop();
    }
    self.0.iter().map(|b| b.as_ref()).collect()
  }
}

fn submenu(h: &AppHandle, inner: &Inner, id: &str, label: &str, mut rows: Rows) -> tauri::Result<Submenu<Wry>> {
  Submenu::with_id_and_items(h, id, inner.text(id, label), true, &rows.refs())
}

/// "Switch Academy ▸" with one row per academy; `None` unless there is one to switch to.
fn academies_menu(h: &AppHandle, inner: &Inner, id_prefix: &str) -> tauri::Result<Option<Submenu<Wry>>> {
  let list = &inner.state.academies;
  if !inner.state.signed_in || list.len() < 2 {
    return Ok(None);
  }
  let mut rows = Rows::default();
  for a in list {
    // The academy the person is in is listed but not clickable (there is nothing to switch).
    let id = format!("{id_prefix}{ACADEMY_PREFIX}{}", a.id);
    rows.add(MenuItem::with_id(h, id, &a.label, !a.current, None::<&str>)?);
  }
  let id = format!("{id_prefix}menu-academies");
  let label = strip_mnemonic(&inner.text("menu-academies", "Switch &academy"));
  Ok(Some(Submenu::with_id_and_items(h, id, label, true, &rows.refs())?))
}

/// The window menu, in the order of the in-app shortcuts sheet. The first submenu is the
/// application menu on macOS; elsewhere it carries Preferences and Quit.
fn build_menu(h: &AppHandle, inner: &Inner) -> tauri::Result<Menu<Wry>> {
  let signed_in = inner.state.signed_in;
  let mac = cfg!(target_os = "macos");

  let mut app_rows = Rows::default();
  if mac {
    let about = AboutMetadata { name: Some(inner.name.clone()), ..Default::default() };
    app_rows.add(PredefinedMenuItem::about(h, inner.os("os-about"), Some(about))?);
    if inner.updater {
      app_rows.add(inner.item(h, "check-updates")?);
    }
    app_rows.sep(h)?;
  }
  if signed_in {
    app_rows.add(inner.item(h, "preferences")?);
    app_rows.sep(h)?;
  }
  if mac {
    app_rows.add(PredefinedMenuItem::services(h, inner.os("os-services"))?);
    app_rows.sep(h)?;
    app_rows.add(PredefinedMenuItem::hide(h, inner.os("os-hide"))?);
    app_rows.add(PredefinedMenuItem::hide_others(h, inner.os("os-hide-others"))?);
    app_rows.add(PredefinedMenuItem::show_all(h, inner.os("os-show-all"))?);
    app_rows.sep(h)?;
  }
  app_rows.add(PredefinedMenuItem::quit(h, inner.os("os-quit"))?);
  // macOS always titles this menu with the app's name; the label matters elsewhere.
  let app_menu = Submenu::with_id_and_items(h, "menu-app", &inner.name, true, &app_rows.refs())?;

  let mut file = Rows::default();
  if inner.allows("new-athlete") {
    file.add(inner.item(h, "new-athlete")?);
    file.sep(h)?;
  }
  if inner.allows("kiosk") {
    file.add(inner.item(h, "kiosk")?);
  }
  if inner.allows("schedule-window") {
    file.add(inner.item(h, "schedule-window")?);
  }
  file.sep(h)?;
  if signed_in {
    file.add(inner.item(h, "sign-out")?);
    file.sep(h)?;
  }
  file.add(PredefinedMenuItem::close_window(h, inner.os("os-close-window"))?);

  let mut edit = Rows::default();
  edit.add(PredefinedMenuItem::undo(h, inner.os("os-undo"))?);
  edit.add(PredefinedMenuItem::redo(h, inner.os("os-redo"))?);
  edit.sep(h)?;
  edit.add(PredefinedMenuItem::cut(h, inner.os("os-cut"))?);
  edit.add(PredefinedMenuItem::copy(h, inner.os("os-copy"))?);
  edit.add(PredefinedMenuItem::paste(h, inner.os("os-paste"))?);
  edit.add(PredefinedMenuItem::select_all(h, inner.os("os-select-all"))?);

  let mut view = Rows::default();
  view.add(inner.item(h, "reload")?);
  view.sep(h)?;
  view.add(inner.item(h, "zoom-reset")?);
  view.add(inner.item(h, "zoom-in")?);
  view.add(inner.item(h, "zoom-out")?);
  view.sep(h)?;
  if signed_in {
    view.add(inner.item(h, "toggle-sidebar")?);
    view.sep(h)?;
  }
  view.add(PredefinedMenuItem::fullscreen(h, inner.os("os-fullscreen"))?);

  // Everything in Go needs a session, so signed out the menu is not there at all.
  let mut go = Rows::default();
  if signed_in {
    go.add(inner.item(h, "palette")?);
    go.add(inner.item(h, "search")?);
    go.add(inner.item(h, "assistant")?);
    go.sep(h)?;
    for id in ["today", "reception"] {
      if inner.allows(id) {
        go.add(inner.item(h, id)?);
      }
    }
    if inner.allows("approvals") {
      go.add(inner.approvals_item(h, MENU_APPROVALS)?);
    }
    go.sep(h)?;
    if let Some(academies) = academies_menu(h, inner, "")? {
      go.add(academies);
    }
  }

  let mut window = Rows::default();
  window.add(PredefinedMenuItem::minimize(h, inner.os("os-minimize"))?);
  window.add(PredefinedMenuItem::maximize(h, inner.os("os-zoom"))?);
  if mac {
    window.sep(h)?;
    window.add(PredefinedMenuItem::bring_all_to_front(h, inner.os("os-bring-all-to-front"))?);
  }

  let mut help = Rows::default();
  if signed_in {
    help.add(inner.item(h, "shortcuts")?);
    help.add(inner.item(h, "help")?);
  }
  // The Mac keeps Check for Updates in the application menu; elsewhere it lives in Help.
  if inner.updater && !mac {
    help.sep(h)?;
    help.add(inner.item(h, "check-updates")?);
  }

  let file = submenu(h, inner, "menu-file", "&File", file)?;
  let edit = submenu(h, inner, "menu-edit", "&Edit", edit)?;
  let view = submenu(h, inner, "menu-view", "&View", view)?;
  let go = if go.is_empty() { None } else { Some(submenu(h, inner, "menu-go", "&Go", go)?) };
  let window = submenu(h, inner, "menu-window", "&Window", window)?;
  // macOS shows its search field in Help, so the menu stays even when it has no rows of ours.
  let help = if help.is_empty() && !mac {
    None
  } else {
    Some(submenu(h, inner, "menu-help", "&Help", help)?)
  };

  let mut top: Vec<&dyn IsMenuItem<Wry>> = vec![&app_menu, &file, &edit, &view];
  if let Some(go) = &go {
    top.push(go);
  }
  top.push(&window);
  if let Some(help) = &help {
    top.push(help);
  }
  let menu = Menu::with_items(h, &top)?;
  #[cfg(target_os = "macos")]
  {
    let _ = window.set_as_windows_menu_for_nsapp();
    if let Some(help) = &help {
      let _ = help.set_as_help_menu_for_nsapp();
    }
  }
  Ok(menu)
}

/// The quick actions shared by the tray and the Dock: search, today's schedule, the check-in
/// station, New Athlete, approvals and the academies. Ids carry `prefix` so the same action can
/// sit in two native menus; `on_menu_event` strips it.
fn quick_actions(h: &AppHandle, inner: &Inner, prefix: &str, rows: &mut Rows) -> tauri::Result<()> {
  if !inner.state.signed_in {
    return Ok(());
  }
  rows.add(inner.plain(h, "search", &format!("{prefix}search"))?);
  for id in ["today", "reception", "kiosk", "new-athlete"] {
    if inner.allows(id) {
      rows.add(inner.plain(h, id, &format!("{prefix}{id}"))?);
    }
  }
  if inner.allows("approvals") && inner.approvals > 0 {
    rows.add(inner.approvals_item(h, &format!("{prefix}{TRAY_APPROVALS}"))?);
  }
  rows.sep(h)?;
  if let Some(academies) = academies_menu(h, inner, prefix)? {
    rows.add(academies);
    rows.sep(h)?;
  }
  Ok(())
}

/// The tray: open the window, the quick actions, quit.
fn build_tray_menu(h: &AppHandle, inner: &Inner) -> tauri::Result<Menu<Wry>> {
  let mut rows = Rows::default();
  let open = format!("Open {}", inner.name);
  rows.add(MenuItem::with_id(h, TRAY_OPEN, inner.text(TRAY_OPEN, &open), true, None::<&str>)?);
  rows.sep(h)?;
  quick_actions(h, inner, "tray:", &mut rows)?;
  rows.add(PredefinedMenuItem::quit(h, inner.os("os-quit"))?);
  Menu::with_items(h, &rows.refs())
}

/// The macOS Dock menu's rows as `(id, label, enabled)`; a `None` id is a separator. The Dock
/// adds its own Options / Show All Windows / Hide / Quit rows below ours.
#[cfg(target_os = "macos")]
fn dock_rows(inner: &Inner) -> Vec<crate::dock::Row> {
  use crate::dock::Row;
  let mut rows = Vec::new();
  if !inner.state.signed_in {
    return rows;
  }
  let label = |id: &str| {
    let (_, fallback, _) = default_of(id).copied().unwrap_or((id, id, None));
    strip_mnemonic(&inner.text(id, fallback))
  };
  rows.push(Row::item("search", label("search"), true));
  for id in ["today", "reception", "kiosk", "new-athlete"] {
    if inner.allows(id) {
      rows.push(Row::item(id, label(id), true));
    }
  }
  if inner.allows("approvals") && inner.approvals > 0 {
    rows.push(Row::item(TRAY_APPROVALS, inner.text(TRAY_APPROVALS, "Approvals"), true));
  }
  if inner.state.academies.len() > 1 {
    rows.push(Row::separator());
    for a in &inner.state.academies {
      rows.push(Row::item(&format!("{ACADEMY_PREFIX}{}", a.id), a.label.clone(), !a.current));
    }
  }
  rows
}

/// Rebuild the window menu, the tray menu and the Dock menu from `inner`.
fn apply(app: &AppHandle, inner: &Inner) {
  match build_menu(app, inner) {
    Ok(menu) => {
      if let Err(e) = app.set_menu(menu) {
        log::warn!("could not set the menu: {e}");
      }
    }
    Err(e) => log::warn!("could not build the menu: {e}"),
  }
  if let Some(tray) = &inner.tray {
    match build_tray_menu(app, inner) {
      Ok(menu) => {
        let _ = tray.set_menu(Some(menu));
      }
      Err(e) => log::warn!("could not build the tray menu: {e}"),
    }
  }
  #[cfg(target_os = "macos")]
  crate::dock::set_rows(app, dock_rows(inner));
}

/// The tray icon. A machine with no system tray (some Linux desktops) just has no icon; the app
/// works without it. macOS gets the monochrome template mark, which the menu bar tints itself.
fn build_tray(h: &AppHandle, inner: &Inner) -> tauri::Result<TrayIcon<Wry>> {
  let menu = build_tray_menu(h, inner)?;
  let mut builder = TrayIconBuilder::with_id(TRAY_ID).tooltip(&inner.name).menu(&menu);
  #[cfg(target_os = "macos")]
  {
    let template = Image::from_bytes(include_bytes!("../icons/tray-template.png"))?;
    builder = builder.icon(template).icon_as_template(true);
  }
  #[cfg(not(target_os = "macos"))]
  if let Some(icon) = h.default_window_icon() {
    builder = builder.icon(icon.clone());
  }
  builder.build(h)
}

fn set_zoom(app: &AppHandle, change: Option<f64>) {
  let native = app.state::<Native>();
  let zoom = {
    let mut inner = native.lock();
    inner.zoom = match change {
      Some(step) => (inner.zoom + step).clamp(ZOOM_MIN, ZOOM_MAX),
      None => 1.0,
    };
    inner.zoom
  };
  if let Some(w) = app.get_webview_window(MAIN_WINDOW) {
    let _ = w.set_zoom(zoom);
  }
}

/// Route a menu / tray / Dock click. Ours are run here; the page's reach it by event (the
/// window is brought forward first, a tray click may come while it is behind another app).
pub fn on_menu_event(app: &AppHandle, id: &str) {
  // The tray's copies of the quick actions carry a prefix (two native items can't share an id).
  let id = id.strip_prefix("tray:").unwrap_or(id);
  match id {
    TRAY_OPEN => focus_main(app),
    MENU_APPROVALS | TRAY_APPROVALS => to_page(app, TRAY_APPROVALS),
    "reload" => {
      if let Some(w) = app.get_webview_window(MAIN_WINDOW) {
        let _ = w.reload();
      }
    }
    "zoom-reset" => set_zoom(app, None),
    "zoom-in" => set_zoom(app, Some(ZOOM_STEP)),
    "zoom-out" => set_zoom(app, Some(-ZOOM_STEP)),
    "kiosk" | "schedule-window" => {
      // Only offered when the page enabled it; checked again because a Dock click can be stale.
      if !app.state::<Native>().lock().allows(id) {
        return;
      }
      let (app, station) = (app.clone(), id == "kiosk");
      // Window creation must not run on the main thread's menu callback (see `kiosk.rs`).
      tauri::async_runtime::spawn(async move {
        let opened = if station {
          kiosk::open_kiosk(app).await
        } else {
          kiosk::open_schedule_window(app).await
        };
        if let Err(e) = opened {
          log::warn!("could not open the window: {e}");
        }
      });
    }
    "check-updates" => {
      let (none, title) = {
        let native = app.state::<Native>();
        let inner = native.lock();
        (
          inner.text("update-none", "You have the latest version."),
          inner.name.clone(),
        )
      };
      shell::check_now(app.clone(), title, none);
    }
    _ if id.starts_with(ACADEMY_PREFIX) => {
      // Only an academy the page listed is forwarded; the server still decides.
      let known = {
        let native = app.state::<Native>();
        let inner = native.lock();
        let wanted = &id[ACADEMY_PREFIX.len()..];
        inner.state.signed_in && inner.state.academies.iter().any(|a| a.id == wanted)
      };
      if known {
        to_page(app, id);
      }
    }
    _ if PAGE_ITEMS.iter().any(|(i, ..)| *i == id) => to_page(app, id),
    // OS-owned items (quit, copy …) carry their own ids and are not ours to forward.
    _ => {}
  }
}

fn to_page(app: &AppHandle, id: &str) {
  focus_main(app);
  let _ = app.emit_to(MAIN_WINDOW, EVENT_MENU, id);
}

/// Build the menu, the tray and the Dock menu (signed out until the page says otherwise);
/// called once from `setup`.
pub fn setup(app: &tauri::App, updater: bool) -> tauri::Result<()> {
  let h = app.handle();
  let mut inner = Inner {
    name: app.package_info().name.clone(),
    updater,
    labels: HashMap::new(),
    accelerators: HashMap::new(),
    state: MenuState::default(),
    approvals: 0,
    zoom: 1.0,
    tray: None,
  };
  if let Some(name) = app.config().product_name.clone() {
    inner.name = name;
  }
  match build_tray(h, &inner) {
    Ok(tray) => inner.tray = Some(tray),
    Err(e) => log::warn!("no tray icon: {e}"),
  }
  #[cfg(target_os = "macos")]
  crate::dock::install(h);
  apply(h, &inner);
  app.manage(Native(Mutex::new(inner)));
  Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MenuEntry {
  id: String,
  label: Option<String>,
  /// A Tauri accelerator (`CmdOrCtrl+Shift+F`).
  accelerator: Option<String>,
}

/// Only what an accelerator can spell; anything else is dropped rather than parsed.
fn accelerator_ok(a: &str) -> bool {
  !a.is_empty()
    && a.len() <= MAX_ACCELERATOR
    && a.chars().all(|c| c.is_ascii_alphanumeric() || "+,./;'[]\\-=`".contains(c))
}

fn clean(s: &str, max: usize) -> String {
  s.chars().filter(|c| !c.is_control()).take(max).collect::<String>().trim().to_string()
}

/// An id the page may name: short, and nothing but letters, digits and `-_:.`.
fn id_ok(id: &str) -> bool {
  !id.is_empty()
    && id.len() <= MAX_ID
    && id.chars().all(|c| c.is_ascii_alphanumeric() || "-_:.".contains(c))
}

/// Relabel / re-key items. Odd ids, empty labels and odd accelerators are ignored; an
/// accelerator is taken only for an item the page acts on (`PAGE_ITEMS`).
#[tauri::command]
pub fn desktop_menu_text(app: AppHandle, native: State<'_, Native>, entries: Vec<MenuEntry>) {
  let mut inner = native.lock();
  let mut changed = false;
  for e in entries.into_iter().take(200) {
    if !id_ok(&e.id) {
      continue;
    }
    if let Some(label) = e.label.as_deref().map(|l| clean(l, MAX_LABEL)).filter(|l| !l.is_empty()) {
      changed |= inner.labels.insert(e.id.clone(), label.clone()) != Some(label);
    }
    if let Some(a) = e.accelerator.filter(|a| accelerator_ok(a)) {
      if PAGE_ITEMS.iter().any(|(i, ..)| *i == e.id) {
        changed |= inner.accelerators.insert(e.id, a.clone()) != Some(a);
      }
    }
  }
  if changed {
    apply(&app, &inner);
  }
}

/// The menus follow the session: see the module comment. Only the main window's word counts
/// (the station and schedule windows load the same page).
#[tauri::command]
pub fn desktop_set_menu_state(
  app: AppHandle,
  window: tauri::Window,
  native: State<'_, Native>,
  signed_in: bool,
  enabled: Vec<String>,
  academies: Vec<Academy>,
) {
  if window.label() != MAIN_WINDOW {
    return;
  }
  let state = MenuState {
    signed_in,
    enabled: enabled.into_iter().filter(|id| id_ok(id)).take(32).collect(),
    academies: academies
      .into_iter()
      .filter(|a| id_ok(&a.id))
      .map(|a| Academy { label: clean(&a.label, MAX_LABEL), ..a })
      .filter(|a| !a.label.is_empty())
      .take(MAX_ACADEMIES)
      .collect(),
  };
  let mut inner = native.lock();
  if inner.state == state {
    return;
  }
  inner.state = state;
  if !signed_in {
    inner.approvals = 0;
  }
  apply(&app, &inner);
}

/// Windows has no badge count: the taskbar button gets a small dot instead (the tray tooltip
/// says how many). Drawn here so there is no extra asset to ship.
#[cfg(windows)]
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
///   (macOS), and the approvals items (`approvalsLabel`, clickable only with something waiting).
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
  let mut inner = native.lock();
  if let Some(tray) = &inner.tray {
    let tip = clean(&tooltip, MAX_LABEL);
    let _ = tray.set_tooltip(Some(if tip.is_empty() { inner.name.as_str() } else { tip.as_str() }));
    let title = if count > 0 { Some(count.to_string()) } else { None };
    let _ = tray.set_title(title);
  }
  let label = clean(&approvals_label, MAX_LABEL);
  let mut changed = inner.approvals != count;
  inner.approvals = count;
  if !label.is_empty() {
    for id in [TRAY_APPROVALS, MENU_APPROVALS] {
      changed |= inner.labels.insert(id.to_string(), label.clone()).as_ref() != Some(&label);
    }
  }
  if changed {
    apply(&app, &inner);
  }
}

/// Ask the OS for notification permission (a no-op where the OS grants it by default).
/// Answers whether notifications are allowed afterwards.
#[tauri::command]
pub fn desktop_allow_notifications(app: AppHandle) -> bool {
  let notifications = app.notification();
  if matches!(notifications.permission_state(), Ok(PermissionState::Granted)) {
    return true;
  }
  matches!(notifications.request_permission(), Ok(PermissionState::Granted))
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

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn ids_and_accelerators_from_the_page_are_narrow() {
    assert!(id_ok("new-athlete"));
    assert!(id_ok("academy:ten_01HZX"));
    assert!(!id_ok(""));
    assert!(!id_ok("a b"));
    assert!(!id_ok(&"x".repeat(MAX_ID + 1)));
    assert!(accelerator_ok("CmdOrCtrl+Shift+F"));
    assert!(accelerator_ok("CmdOrCtrl+,"));
    assert!(!accelerator_ok("Cmd Or Ctrl"));
    assert!(!accelerator_ok(""));
  }

  #[test]
  fn no_item_id_is_listed_twice_and_shell_chords_stay_out_of_the_page_table() {
    let mut seen = HashSet::new();
    for (id, ..) in PAGE_ITEMS.iter().chain(SHELL_ITEMS) {
      assert!(seen.insert(*id), "{id} is listed twice");
    }
    let page: HashSet<_> = PAGE_ITEMS.iter().filter_map(|(_, _, a)| *a).collect();
    for (id, _, a) in SHELL_ITEMS {
      if let Some(a) = a {
        assert!(!page.contains(a), "{id} reuses {a}");
      }
    }
  }

  #[test]
  fn optional_items_need_a_session_and_the_pages_word() {
    let mut inner = Inner {
      name: "Academorix".into(),
      updater: false,
      labels: HashMap::new(),
      accelerators: HashMap::new(),
      state: MenuState::default(),
      approvals: 0,
      zoom: 1.0,
      tray: None,
    };
    inner.state.enabled.insert("new-athlete".into());
    assert!(!inner.allows("new-athlete"), "signed out offers nothing");
    inner.state.signed_in = true;
    assert!(inner.allows("new-athlete"));
    assert!(!inner.allows("kiosk"), "not enabled by the page");
    assert_eq!(inner.text("help", "Help centre"), "Help centre");
    inner.labels.insert("help".into(), "مركز المساعدة".into());
    assert_eq!(inner.text("help", "Help Centre"), "مركز المساعدة");
    assert_eq!(strip_mnemonic("&Register an athlete"), "Register an athlete");
  }
}
