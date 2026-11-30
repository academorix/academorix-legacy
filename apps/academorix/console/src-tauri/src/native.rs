//! Native shell for the desktop console (backlog 3D.6): the application menu with its keyboard
//! shortcuts, the tray icon, the macOS Dock menu, the dock / taskbar badge and native
//! notifications.
//!
//! Rust owns every native object; the webview never gets a plugin permission for them. It talks
//! to this module through one event and a few commands (the ids and names are the contract with
//! `src/lib/desktop.ts`):
//!
//! * `desktop:menu` (payload: an item id) — a menu, tray or Dock item the page must act on was
//!   chosen. Ids: every row of `PAGE_ITEMS` below, and `academy:<id>` (switch academy; the id
//!   is only a hint the server checks against the person's memberships). Everything else
//!   (`SHELL_ITEMS`, the OS-owned items) is handled here.
//! * `desktop_menu_text` — the page sends the translated label of every item it knows. The
//!   menus exist before the page has loaded, in English, and never depend on it.
//! * `desktop_set_menu_state` — the menus follow the session. The page says whether someone is
//!   signed in, which optional items the server's answers allow for this person (`enabled`:
//!   `new-athlete`, `today`, `reception`, `kiosk`, `schedule-window`), and the academies they
//!   can switch between. Signed out, nothing that needs a session is offered. The shell never
//!   decides a permission itself; an item the page did not enable is not built.
//! * `desktop_set_typing` — a text field has the focus: accelerators the shortcut table does
//!   not mark `whileTyping` are lifted until it loses it, so ⌘B in a field types, not toggles.
//! * `desktop_set_attention` — unread count: dock / taskbar badge, tray tooltip, title and header.
//! * `desktop_notify` — a native notification (the page decides what and when; the text never
//!   carries a child's name, see the PII table in `AGENTS.md`). Not shown while the person has
//!   paused notifications from the tray.
//!
//! Accelerators come from the console's ONE shortcut table: `shortcuts.json` beside this crate
//! is generated from `src/components/platform/command-center/shortcuts.ts`
//! (`scripts/desktop-shortcuts.mjs`; `scripts/shortcuts.test.mjs` fails when it is stale).
//! There is no list of keys in this file.
//!
//! The window menu, the tray menu and the Dock menu are described by plain models
//! (`window_menu`, `tray_menu`, `dock_rows`) built from one `Inner`, then rendered; they are
//! rebuilt whenever it changes, so the three never disagree, and the models are unit-tested:
//! no top-level menu is ever empty. Labels carry `&` mnemonics (Alt+F opens File on Windows);
//! muda turns them into `_` on Linux and drops them on macOS.
use std::collections::{HashMap, HashSet};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Deserialize;
#[cfg(any(windows, target_os = "macos"))]
use tauri::image::Image;
use tauri::menu::{
  AboutMetadata, CheckMenuItem, IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu,
};
use tauri::tray::{TrayIcon, TrayIconBuilder};
use tauri::{AppHandle, Emitter, Manager, State, Wry};
use tauri_plugin_notification::{NotificationExt, PermissionState};

use crate::prefs::ShellPrefs;
use crate::shell::focus_main;
use crate::{kiosk, shell, startup, MAIN_WINDOW};

const EVENT_MENU: &str = "desktop:menu";
const TRAY_ID: &str = "main";
const TRAY_OPEN: &str = "tray-open";
/// Prefix of a "switch to this academy" item; the rest is the academy's id.
const ACADEMY_PREFIX: &str = "academy:";
/// The tray's copies of items carry this (two native items cannot share an id).
const TRAY_PREFIX: &str = "tray:";
const MAX_TITLE: usize = 120;
const MAX_BODY: usize = 240;
const MAX_LABEL: usize = 80;
const MAX_ID: usize = 80;
const MAX_ACADEMIES: usize = 12;
const ZOOM_STEP: f64 = 0.1;
const ZOOM_MIN: f64 = 0.5;
const ZOOM_MAX: f64 = 2.0;

/// Items the page acts on: `(id, default label)`.
const PAGE_ITEMS: &[(&str, &str)] = &[
  ("palette", "Open the &command centre"),
  ("search", "&Search"),
  ("new-athlete", "&Register an athlete"),
  ("assistant", "Ask the &assistant"),
  ("toggle-sidebar", "Collapse or expand the &sidebar"),
  ("preferences", "&Settings…"),
  ("today", "&Today's schedule"),
  ("reception", "&Reception"),
  ("shortcuts", "&Keyboard shortcuts"),
  ("contact", "&Contact support"),
  ("sign-in", "Sign &in…"),
  ("sign-out", "Sign &out"),
];

/// Items this module runs itself (the page never hears of them): `(id, default label)`.
const SHELL_ITEMS: &[(&str, &str)] = &[
  ("reload", "&Reload"),
  ("zoom-reset", "&Actual size"),
  ("zoom-in", "Zoom &in"),
  ("zoom-out", "Zoom &out"),
  ("kiosk", "Open &check-in station"),
  ("schedule-window", "Open schedule in a new &window"),
  ("check-updates", "Check for &updates…"),
  ("help-site", "Academorix &Help"),
  ("whats-new", "What's &New"),
  ("privacy-policy", "&Privacy policy"),
  ("terms", "&Terms"),
  ("mute-hour", "Pause notifications for 1 hour"),
  ("mute-day", "Pause notifications until tomorrow"),
  ("open-at-login", "Open at login"),
  (TRAY_OPEN, "Open Academorix"),
  // Non-production builds only.
  ("show-welcome", "Show welcome again"),
];

/// Pages of ours outside the console, opened in the browser. The landing's address can be set
/// for a build (`VITE_LANDING_URL`, the variable the console reads too). No item opens
/// help.academorix.com: it serves the console until the docs deploy lands (ACA-2124).
/// The landing's release notes (`CHANGELOG_PATH` in @academorix/domain walkthroughs/whats-new.ts).
const CHANGELOG_PATH: &str = "/resources/changelog";
fn landing(path: &str) -> String {
  let base = option_env!("VITE_LANDING_URL").map(str::trim).filter(|b| !b.is_empty());
  format!("{}{path}", base.unwrap_or("https://academorix.com").trim_end_matches('/'))
}

/// `shortcuts.json`: the console's shortcut table as the menus need it (see the module comment).
#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct Shortcuts {
  /// Menu item id → accelerator (`CmdOrCtrl+Shift+F`).
  accelerators: HashMap<String, String>,
  /// Menu item ids whose shortcut also fires inside a text field.
  while_typing: HashSet<String>,
}

fn shortcuts() -> Shortcuts {
  serde_json::from_str(include_str!("../shortcuts.json")).unwrap_or_default()
}

/// What the page last said about the session.
#[derive(Default, Clone, PartialEq, Eq)]
struct MenuState {
  signed_in: bool,
  /// Optional items the server's answers allow for this person.
  enabled: HashSet<String>,
  academies: Vec<Academy>,
  /// The person's clock, minutes east of UTC ("until tomorrow" is their midnight).
  utc_offset_minutes: i32,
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
  /// A staging or debug build: Help offers "Show welcome again".
  testing: bool,
  shortcuts: Shortcuts,
  labels: HashMap<String, String>,
  state: MenuState,
  /// A text field has the focus in the page.
  typing: bool,
  /// Unread inbox items (the page's last count) and the tray's words for it.
  badge: u32,
  tooltip: String,
  /// Native notifications are paused until then.
  muted_until: Option<SystemTime>,
  /// "Open at login" as the OS has it (read when the menus are built).
  open_at_login: bool,
  prefs: ShellPrefs,
  zoom: f64,
  tray: Option<TrayIcon<Wry>>,
}

pub struct Native(Mutex<Inner>);

impl Native {
  fn lock(&self) -> MutexGuard<'_, Inner> {
    self.0.lock().unwrap_or_else(|e| e.into_inner())
  }
}

fn default_label(id: &str) -> &'static str {
  PAGE_ITEMS.iter().chain(SHELL_ITEMS).find(|(i, _)| *i == id).map_or("", |(_, l)| l)
}

fn strip_mnemonic(label: &str) -> String {
  label.replace('&', "")
}

// --- the models ----------------------------------------------------------------------------------

/// Items the OS runs itself.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Os {
  About,
  Services,
  Hide,
  HideOthers,
  ShowAll,
  Quit,
  CloseWindow,
  Undo,
  Redo,
  Cut,
  Copy,
  Paste,
  SelectAll,
  Fullscreen,
  Minimize,
  Zoom,
  BringAllToFront,
}

/// One row of a menu, before it becomes a native item.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Row {
  /// One of ours (`PAGE_ITEMS` / `SHELL_ITEMS`), by id.
  Item { id: &'static str, enabled: bool },
  /// A row whose words are not in the tables (an academy, the tray's header).
  Text { id: String, label: String, enabled: bool },
  /// One of ours with a tick.
  Check { id: &'static str, checked: bool },
  Os(Os),
  Separator,
  Submenu { id: &'static str, label: &'static str, rows: Vec<Row> },
}

impl Row {
  fn item(id: &'static str) -> Self {
    Row::Item { id, enabled: true }
  }

  /// Whether the row is something the person can use (a separator or a greyed row is not).
  #[cfg(test)]
  fn usable(&self) -> bool {
    match self {
      Row::Item { enabled, .. } | Row::Text { enabled, .. } => *enabled,
      Row::Check { .. } | Row::Os(_) => true,
      Row::Separator => false,
      Row::Submenu { rows, .. } => rows.iter().any(Row::usable),
    }
  }
}

/// Separators never lead, trail or double up, so a section that is not offered leaves no gap.
fn tidy(rows: Vec<Row>) -> Vec<Row> {
  let mut out: Vec<Row> = Vec::new();
  for row in rows {
    if row == Row::Separator && matches!(out.last(), None | Some(Row::Separator)) {
      continue;
    }
    out.push(row);
  }
  if out.last() == Some(&Row::Separator) {
    out.pop();
  }
  out
}

struct TopMenu {
  id: &'static str,
  label: &'static str,
  rows: Vec<Row>,
}

impl Inner {
  fn new(name: String, updater: bool, prefs: ShellPrefs) -> Self {
    Self {
      name,
      updater,
      testing: false,
      shortcuts: shortcuts(),
      labels: HashMap::new(),
      state: MenuState::default(),
      typing: false,
      badge: 0,
      tooltip: String::new(),
      muted_until: None,
      open_at_login: false,
      prefs,
      zoom: 1.0,
      tray: None,
    }
  }

  /// The page's label for `id`, else `fallback`.
  fn text(&self, id: &str, fallback: &str) -> String {
    self.labels.get(id).cloned().unwrap_or_else(|| fallback.to_string())
  }

  /// A translated label for an OS-owned item, when the page sent one (else the OS names it).
  fn os_label(&self, os: Os) -> Option<&str> {
    let id = match os {
      Os::About => "os-about",
      Os::Services => "os-services",
      Os::Hide => "os-hide",
      Os::HideOthers => "os-hide-others",
      Os::ShowAll => "os-show-all",
      Os::Quit => "os-quit",
      Os::CloseWindow => "os-close-window",
      Os::Undo => "os-undo",
      Os::Redo => "os-redo",
      Os::Cut => "os-cut",
      Os::Copy => "os-copy",
      Os::Paste => "os-paste",
      Os::SelectAll => "os-select-all",
      Os::Fullscreen => "os-fullscreen",
      Os::Minimize => "os-minimize",
      Os::Zoom => "os-zoom",
      Os::BringAllToFront => "os-bring-all-to-front",
    };
    self.labels.get(id).map(String::as_str)
  }

  fn allows(&self, id: &str) -> bool {
    self.state.signed_in && self.state.enabled.contains(id)
  }

  /// The item's accelerator from the shortcut table; none while typing unless the table says so.
  fn accelerator(&self, id: &str) -> Option<&str> {
    if self.typing && !self.shortcuts.while_typing.contains(id) {
      return None;
    }
    self.shortcuts.accelerators.get(id).map(String::as_str)
  }

  fn muted(&self, now: SystemTime) -> bool {
    self.muted_until.is_some_and(|until| until > now)
  }

  /// "Switch academy ▸": one row per academy; nothing unless there is one to switch to.
  fn academies(&self) -> Option<Row> {
    let list = &self.state.academies;
    if !self.state.signed_in || list.len() < 2 {
      return None;
    }
    let rows = list
      .iter()
      // The academy the person is in is listed but not clickable (nothing to switch).
      .map(|a| Row::Text {
        id: format!("{ACADEMY_PREFIX}{}", a.id),
        label: a.label.clone(),
        enabled: !a.current,
      })
      .collect();
    Some(Row::Submenu { id: "menu-academies", label: "Switch &academy", rows })
  }

  /// The quick actions the Go menu, the tray and the Dock share, in one order.
  fn quick_actions(&self) -> Vec<Row> {
    let mut rows = vec![Row::item("search")];
    for id in ["today", "reception", "kiosk", "new-athlete"] {
      if self.allows(id) {
        rows.push(Row::item(id));
      }
    }
    rows
  }

  /// The window menu, in the order of the in-app shortcuts sheet. The first menu is the
  /// application menu on macOS; elsewhere it carries Settings and Quit. Every menu here has
  /// at least one usable row in every state; a menu with nothing to offer (Go, signed out) is
  /// left out, never shown empty.
  fn window_menu(&self, mac: bool) -> Vec<TopMenu> {
    let signed_in = self.state.signed_in;
    let mut app = Vec::new();
    if mac {
      app.push(Row::Os(Os::About));
      if self.updater {
        app.push(Row::item("check-updates"));
      }
      app.push(Row::Separator);
    }
    // Settings needs the console; signed out it is there, greyed, where people look for it.
    app.push(Row::Item { id: "preferences", enabled: signed_in });
    app.push(Row::Separator);
    if mac {
      app.extend([
        Row::Os(Os::Services),
        Row::Separator,
        Row::Os(Os::Hide),
        Row::Os(Os::HideOthers),
        Row::Os(Os::ShowAll),
        Row::Separator,
      ]);
    }
    app.push(Row::Os(Os::Quit));

    let mut file = Vec::new();
    if self.allows("new-athlete") {
      file.extend([Row::item("new-athlete"), Row::Separator]);
    }
    for id in ["kiosk", "schedule-window"] {
      if self.allows(id) {
        file.push(Row::item(id));
      }
    }
    file.push(Row::Separator);
    if signed_in {
      file.extend([Row::item("sign-out"), Row::Separator]);
    } else {
      file.extend([Row::item("sign-in"), Row::Separator]);
    }
    file.push(Row::Os(Os::CloseWindow));

    let edit = vec![
      Row::Os(Os::Undo),
      Row::Os(Os::Redo),
      Row::Separator,
      Row::Os(Os::Cut),
      Row::Os(Os::Copy),
      Row::Os(Os::Paste),
      Row::Os(Os::SelectAll),
    ];

    let mut view = vec![
      Row::item("reload"),
      Row::Separator,
      Row::item("zoom-reset"),
      Row::item("zoom-in"),
      Row::item("zoom-out"),
      Row::Separator,
    ];
    if signed_in {
      view.extend([Row::item("toggle-sidebar"), Row::Separator]);
    }
    view.push(Row::Os(Os::Fullscreen));

    let mut window = vec![Row::Os(Os::Minimize), Row::Os(Os::Zoom)];
    if mac {
      window.extend([Row::Separator, Row::Os(Os::BringAllToFront)]);
    }

    // Help always works: help, the legal pages and contact open without a session.
    let mut help = vec![
      Row::item("help-site"),
      // DESK-2: the release notes on demand (the landing's changelog, signed in or not).
      Row::item("whats-new"),
      Row::Item { id: "shortcuts", enabled: signed_in },
      Row::item("contact"),
      Row::Separator,
      Row::item("privacy-policy"),
      Row::item("terms"),
    ];
    if self.testing {
      help.extend([Row::Separator, Row::item("show-welcome")]);
    }
    // The Mac keeps Check for Updates in the application menu; elsewhere it lives in Help.
    if self.updater && !mac {
      help.extend([Row::Separator, Row::item("check-updates")]);
    }

    let mut menus = vec![
      TopMenu { id: "menu-app", label: "", rows: app },
      TopMenu { id: "menu-file", label: "&File", rows: file },
      TopMenu { id: "menu-edit", label: "&Edit", rows: edit },
      TopMenu { id: "menu-view", label: "&View", rows: view },
    ];
    if signed_in {
      // Everything in Go needs a session, so signed out the menu is not there at all.
      let mut go =
        vec![Row::item("palette"), Row::item("search"), Row::item("assistant"), Row::Separator];
      // File already has Register an athlete and the windows; Go has the places.
      for id in ["today", "reception"] {
        if self.allows(id) {
          go.push(Row::item(id));
        }
      }
      go.push(Row::Separator);
      go.extend(self.academies());
      menus.push(TopMenu { id: "menu-go", label: "&Go", rows: go });
    }
    menus.push(TopMenu { id: "menu-window", label: "&Window", rows: window });
    menus.push(TopMenu { id: "menu-help", label: "&Help", rows: help });
    for menu in &mut menus {
      menu.rows = tidy(std::mem::take(&mut menu.rows));
    }
    menus
  }

  /// The tray. Signed out: open, sign in, updates, quit. Signed in: the academy and its unread
  /// count as a header, the quick actions, the academies, pause notifications, open at login.
  fn tray_menu(&self, now: SystemTime) -> Vec<Row> {
    let mut rows = Vec::new();
    if self.state.signed_in {
      let academy = self.state.academies.iter().find(|a| a.current).map(|a| a.label.as_str());
      let header = match (academy, self.badge > 0 && !self.tooltip.is_empty()) {
        (Some(name), true) => format!("{name} · {}", self.tooltip),
        (Some(name), false) => name.to_string(),
        (None, true) => self.tooltip.clone(),
        (None, false) => self.name.clone(),
      };
      rows.push(Row::Text { id: "tray-header".into(), label: header, enabled: false });
      rows.push(Row::Separator);
    }
    rows.push(Row::item(TRAY_OPEN));
    if self.state.signed_in {
      rows.extend(self.quick_actions());
      rows.push(Row::Separator);
      rows.extend(self.academies());
      rows.push(Row::Separator);
      // One of the two carries the tick while notifications are paused.
      let muted = self.muted(now);
      let long = muted && self.muted_until.is_some_and(|u| u > now + Duration::from_secs(3600));
      rows.push(Row::Check { id: "mute-hour", checked: muted && !long });
      rows.push(Row::Check { id: "mute-day", checked: long });
      rows.push(Row::Separator);
    } else {
      rows.push(Row::item("sign-in"));
      rows.push(Row::Separator);
    }
    rows.push(Row::Check { id: "open-at-login", checked: self.open_at_login });
    if self.updater {
      rows.push(Row::item("check-updates"));
    }
    rows.push(Row::Separator);
    rows.push(Row::Os(Os::Quit));
    tidy(rows)
  }

  /// The macOS Dock menu: the quick actions and the academies. The Dock adds its own Options /
  /// Show All Windows / Hide / Quit rows below ours.
  #[cfg_attr(not(target_os = "macos"), allow(dead_code))]
  fn dock_menu(&self) -> Vec<Row> {
    if !self.state.signed_in {
      return Vec::new();
    }
    let mut rows = self.quick_actions();
    if let Some(Row::Submenu { rows: academies, .. }) = self.academies() {
      rows.push(Row::Separator);
      rows.extend(academies);
    }
    rows
  }
}

// --- rendering -----------------------------------------------------------------------------------

fn os_item(h: &AppHandle, inner: &Inner, os: Os) -> tauri::Result<PredefinedMenuItem<Wry>> {
  let text = inner.os_label(os);
  match os {
    Os::About => {
      let about = AboutMetadata { name: Some(inner.name.clone()), ..Default::default() };
      PredefinedMenuItem::about(h, text, Some(about))
    }
    Os::Services => PredefinedMenuItem::services(h, text),
    Os::Hide => PredefinedMenuItem::hide(h, text),
    Os::HideOthers => PredefinedMenuItem::hide_others(h, text),
    Os::ShowAll => PredefinedMenuItem::show_all(h, text),
    Os::Quit => PredefinedMenuItem::quit(h, text),
    Os::CloseWindow => PredefinedMenuItem::close_window(h, text),
    Os::Undo => PredefinedMenuItem::undo(h, text),
    Os::Redo => PredefinedMenuItem::redo(h, text),
    Os::Cut => PredefinedMenuItem::cut(h, text),
    Os::Copy => PredefinedMenuItem::copy(h, text),
    Os::Paste => PredefinedMenuItem::paste(h, text),
    Os::SelectAll => PredefinedMenuItem::select_all(h, text),
    Os::Fullscreen => PredefinedMenuItem::fullscreen(h, text),
    Os::Minimize => PredefinedMenuItem::minimize(h, text),
    Os::Zoom => PredefinedMenuItem::maximize(h, text),
    Os::BringAllToFront => PredefinedMenuItem::bring_all_to_front(h, text),
  }
}

/// Native items for `rows`. `prefix` goes on every id of ours (the tray's copies); `keys` says
/// whether to show accelerators (the window menu does; the tray has none).
fn render(
  h: &AppHandle,
  inner: &Inner,
  rows: &[Row],
  prefix: &str,
  keys: bool,
) -> tauri::Result<Vec<Box<dyn IsMenuItem<Wry>>>> {
  let mut out: Vec<Box<dyn IsMenuItem<Wry>>> = Vec::new();
  for row in rows {
    match row {
      Row::Item { id, enabled } => {
        let label = inner.text(id, default_label(id));
        let label = if keys { label } else { strip_mnemonic(&label) };
        let accelerator = if keys { inner.accelerator(id) } else { None };
        out.push(Box::new(MenuItem::with_id(h, format!("{prefix}{id}"), label, *enabled, accelerator)?));
      }
      Row::Text { id, label, enabled } => {
        out.push(Box::new(MenuItem::with_id(h, format!("{prefix}{id}"), label, *enabled, None::<&str>)?));
      }
      Row::Check { id, checked } => {
        let label = strip_mnemonic(&inner.text(id, default_label(id)));
        out.push(Box::new(CheckMenuItem::with_id(
          h,
          format!("{prefix}{id}"),
          label,
          true,
          *checked,
          None::<&str>,
        )?));
      }
      Row::Os(os) => out.push(Box::new(os_item(h, inner, *os)?)),
      Row::Separator => out.push(Box::new(PredefinedMenuItem::separator(h)?)),
      Row::Submenu { id, label, rows } => {
        let items = render(h, inner, rows, prefix, keys)?;
        let refs: Vec<&dyn IsMenuItem<Wry>> = items.iter().map(|b| b.as_ref()).collect();
        let label = inner.text(id, label);
        let label = if keys { label } else { strip_mnemonic(&label) };
        out.push(Box::new(Submenu::with_id_and_items(h, format!("{prefix}{id}"), label, true, &refs)?));
      }
    }
  }
  Ok(out)
}

fn build_menu(h: &AppHandle, inner: &Inner) -> tauri::Result<Menu<Wry>> {
  let mut submenus = Vec::new();
  for top in inner.window_menu(cfg!(target_os = "macos")) {
    let items = render(h, inner, &top.rows, "", true)?;
    let refs: Vec<&dyn IsMenuItem<Wry>> = items.iter().map(|b| b.as_ref()).collect();
    // macOS always titles the application menu with the app's name; the label matters elsewhere.
    let label = if top.id == "menu-app" { inner.name.clone() } else { inner.text(top.id, top.label) };
    submenus.push((top.id, Submenu::with_id_and_items(h, top.id, label, true, &refs)?));
  }
  let refs: Vec<&dyn IsMenuItem<Wry>> = submenus.iter().map(|(_, s)| s as &dyn IsMenuItem<Wry>).collect();
  let menu = Menu::with_items(h, &refs)?;
  #[cfg(target_os = "macos")]
  for (id, submenu) in &submenus {
    if *id == "menu-window" {
      let _ = submenu.set_as_windows_menu_for_nsapp();
    } else if *id == "menu-help" {
      let _ = submenu.set_as_help_menu_for_nsapp();
    }
  }
  Ok(menu)
}

fn build_tray_menu(h: &AppHandle, inner: &Inner) -> tauri::Result<Menu<Wry>> {
  let items = render(h, inner, &inner.tray_menu(SystemTime::now()), TRAY_PREFIX, false)?;
  let refs: Vec<&dyn IsMenuItem<Wry>> = items.iter().map(|b| b.as_ref()).collect();
  Menu::with_items(h, &refs)
}

#[cfg(target_os = "macos")]
fn dock_rows(inner: &Inner) -> Vec<crate::dock::Row> {
  use crate::dock;
  inner
    .dock_menu()
    .into_iter()
    .filter_map(|row| match row {
      Row::Item { id, enabled } => {
        Some(dock::Row::item(id, strip_mnemonic(&inner.text(id, default_label(id))), enabled))
      }
      Row::Text { id, label, enabled } => Some(dock::Row::item(&id, label, enabled)),
      Row::Separator => Some(dock::Row::separator()),
      _ => None,
    })
    .collect()
}

/// Rebuild the window menu, the tray menu and the Dock menu from `inner`.
fn apply(app: &AppHandle, inner: &mut Inner) {
  inner.open_at_login = startup::is_enabled(app);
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
/// works without it. macOS gets the monochrome template mark, which the menu bar tints itself,
/// and a click opens the menu there (the platform's convention).
fn build_tray(h: &AppHandle, inner: &Inner) -> tauri::Result<TrayIcon<Wry>> {
  let menu = build_tray_menu(h, inner)?;
  let mut builder = TrayIconBuilder::with_id(TRAY_ID)
    .tooltip(&inner.name)
    .menu(&menu)
    .show_menu_on_left_click(true);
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

/// The person's next midnight, from their clock's offset (no time-zone database needed).
fn next_local_midnight(now: SystemTime, utc_offset_minutes: i32) -> SystemTime {
  const DAY: i64 = 86_400;
  let utc = now.duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64);
  let local = utc + i64::from(utc_offset_minutes) * 60;
  let until = DAY - local.rem_euclid(DAY);
  now + Duration::from_secs(until as u64)
}

fn open_in_browser(app: &AppHandle, url: &str) {
  if let Err(e) = tauri_plugin_opener::OpenerExt::opener(app).open_url(url, None::<&str>) {
    log::warn!("could not open the browser: {e}");
  }
}

/// Route a menu / tray / Dock click. Ours are run here; the page's reach it by event (the
/// window is brought forward first, a tray click may come while it is behind another app).
pub fn on_menu_event(app: &AppHandle, id: &str) {
  let id = id.strip_prefix(TRAY_PREFIX).unwrap_or(id);
  let native = app.state::<Native>();
  match id {
    TRAY_OPEN => focus_main(app),
    "reload" => {
      if let Some(w) = app.get_webview_window(MAIN_WINDOW) {
        let _ = w.reload();
      }
    }
    "zoom-reset" => set_zoom(app, None),
    "zoom-in" => set_zoom(app, Some(ZOOM_STEP)),
    "zoom-out" => set_zoom(app, Some(-ZOOM_STEP)),
    // ACA-2124: Help opens the console's own help panel; signed out, the landing's contact page.
    "help-site" if native.lock().state.signed_in => to_page(app, "help"),
    "help-site" => open_in_browser(app, &landing("/contact")),
    "whats-new" => open_in_browser(app, &landing(CHANGELOG_PATH)),
    "show-welcome" => crate::welcome::show_again(app),
    "privacy-policy" => open_in_browser(app, &landing("/legal/privacy")),
    "terms" => open_in_browser(app, &landing("/legal/terms")),
    // Signed in, the console's own contact form; signed out, the landing's.
    "contact" if !native.lock().state.signed_in => open_in_browser(app, &landing("/contact")),
    "mute-hour" | "mute-day" => {
      let mut inner = native.lock();
      let now = SystemTime::now();
      let hour = now + Duration::from_secs(3600);
      let target = if id == "mute-hour" {
        hour
      } else {
        // Never shorter than the hour option, however close midnight is.
        next_local_midnight(now, inner.state.utc_offset_minutes).max(hour + Duration::from_secs(1))
      };
      // Choosing the ticked one again resumes notifications.
      let same = inner.muted(now)
        && inner.muted_until.is_some_and(|u| (u > hour) == (id == "mute-day"));
      inner.muted_until = if same { None } else { Some(target) };
      apply(app, &mut inner);
    }
    "open-at-login" => {
      let on = startup::is_enabled(app);
      if let Err(e) = startup::set(app, !on) {
        log::warn!("could not change Open at login: {e}");
      }
      apply(app, &mut native.lock());
    }
    "kiosk" | "schedule-window" => {
      // Only offered when the page enabled it; checked again because a Dock click can be stale.
      if !native.lock().allows(id) {
        return;
      }
      let (app, station) = (app.clone(), id == "kiosk");
      // Window creation must not run on the main thread's menu callback (see `kiosk.rs`).
      tauri::async_runtime::spawn(async move {
        let opened = if station {
          kiosk::open_station(app).await
        } else {
          kiosk::open_schedule(app).await
        };
        if let Err(e) = opened {
          log::warn!("could not open the window: {e}");
        }
      });
    }
    "check-updates" => {
      let (none, title) = {
        let inner = native.lock();
        (inner.text("update-none", "You have the latest version."), inner.name.clone())
      };
      shell::check_now(app.clone(), title, none);
    }
    _ if id.starts_with(ACADEMY_PREFIX) => {
      // Only an academy the page listed is forwarded; the server still decides.
      let known = {
        let inner = native.lock();
        let wanted = &id[ACADEMY_PREFIX.len()..];
        inner.state.signed_in && inner.state.academies.iter().any(|a| a.id == wanted)
      };
      if known {
        to_page(app, id);
      }
    }
    _ if PAGE_ITEMS.iter().any(|(i, _)| *i == id) => to_page(app, id),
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
pub fn setup(app: &tauri::App, updater: bool, prefs: ShellPrefs) -> tauri::Result<()> {
  let h = app.handle();
  let name = app.config().product_name.clone().unwrap_or_else(|| app.package_info().name.clone());
  let mut inner = Inner::new(name, updater, prefs);
  inner.testing = crate::welcome::testing_build(h);
  match build_tray(h, &inner) {
    Ok(tray) => {
      // Built either way, so turning it on later needs no rebuild; hidden when switched off.
      let _ = tray.set_visible(prefs.tray);
      inner.tray = Some(tray);
    }
    Err(e) => log::warn!("no tray icon: {e}"),
  }
  #[cfg(target_os = "macos")]
  crate::dock::install(h);
  apply(h, &mut inner);
  app.manage(Native(Mutex::new(inner)));
  Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MenuEntry {
  id: String,
  label: String,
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

/// Relabel items in the person's language. Odd ids and empty labels are ignored.
#[tauri::command]
pub fn desktop_menu_text(app: AppHandle, native: State<'_, Native>, entries: Vec<MenuEntry>) {
  let mut inner = native.lock();
  let mut changed = false;
  for e in entries.into_iter().take(200) {
    let label = clean(&e.label, MAX_LABEL);
    if id_ok(&e.id) && !label.is_empty() {
      changed |= inner.labels.insert(e.id, label.clone()) != Some(label);
    }
  }
  if changed {
    apply(&app, &mut inner);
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
  utc_offset_minutes: Option<i32>,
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
    utc_offset_minutes: utc_offset_minutes.unwrap_or(0).clamp(-14 * 60, 14 * 60),
  };
  let mut inner = native.lock();
  if inner.state == state {
    return;
  }
  inner.state = state;
  if !signed_in {
    inner.badge = 0;
    inner.tooltip.clear();
    inner.muted_until = None;
  }
  apply(&app, &mut inner);
}

/// A text field in the page gained or lost the focus (see `Inner::accelerator`).
#[tauri::command]
pub fn desktop_set_typing(app: AppHandle, window: tauri::Window, native: State<'_, Native>, typing: bool) {
  if window.label() != MAIN_WINDOW {
    return;
  }
  let mut inner = native.lock();
  if inner.typing != typing {
    inner.typing = typing;
    apply(&app, &mut inner);
  }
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

/// The Dock / launcher badge; Windows has no count, so its taskbar button gets a dot.
fn show_badge(app: &AppHandle, count: u32) {
  if let Some(w) = app.get_webview_window(MAIN_WINDOW) {
    let _ = w.set_badge_count(if count > 0 { Some(i64::from(count)) } else { None });
    // `set_overlay_icon` exists on Windows only, so this must be compiled out elsewhere.
    #[cfg(windows)]
    {
      let overlay = if count > 0 { Some(overlay_dot()) } else { None };
      let _ = w.set_overlay_icon(overlay);
    }
  }
}

/// The person's choices for the tray icon and the badge (`prefs.rs`).
pub fn prefs(app: &AppHandle) -> ShellPrefs {
  app.state::<Native>().lock().prefs
}

pub fn set_prefs(app: &AppHandle, prefs: ShellPrefs) {
  let native = app.state::<Native>();
  let mut inner = native.lock();
  inner.prefs = prefs;
  if let Some(tray) = &inner.tray {
    let _ = tray.set_visible(prefs.tray);
  }
  show_badge(app, if prefs.badge { inner.badge } else { 0 });
}

/// "Open at login" changed from the page: the tray's tick follows.
pub fn refresh(app: &AppHandle) {
  apply(app, &mut app.state::<Native>().lock());
}

/// Unread inbox items for the signed-in person: `count` 0 clears everything.
///
/// * macOS / Linux: the dock / launcher badge. Windows: a dot on the taskbar button.
/// * Tray: tooltip (`tooltip`, also the header's words), and the count as a title next to the
///   icon where the OS draws one (macOS).
#[tauri::command]
pub fn desktop_set_attention(app: AppHandle, native: State<'_, Native>, count: u32, tooltip: String) {
  let mut inner = native.lock();
  let tip = clean(&tooltip, MAX_LABEL);
  let changed = inner.badge != count || inner.tooltip != tip;
  inner.badge = count;
  inner.tooltip = tip;
  show_badge(&app, if inner.prefs.badge { count } else { 0 });
  if let Some(tray) = &inner.tray {
    let tip = if inner.tooltip.is_empty() { inner.name.as_str() } else { inner.tooltip.as_str() };
    let _ = tray.set_tooltip(Some(tip));
    let title = if count > 0 { Some(count.to_string()) } else { None };
    let _ = tray.set_title(title);
  }
  if changed {
    apply(&app, &mut inner);
  }
}

/// Show a native notification, only if the OS has granted permission (never asks) and the
/// person has not paused notifications from the tray.
#[tauri::command]
pub fn desktop_notify(app: AppHandle, native: State<'_, Native>, title: String, body: String) {
  let title = clean(&title, MAX_TITLE);
  if title.is_empty() || native.lock().muted(SystemTime::now()) {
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

  fn inner(signed_in: bool) -> Inner {
    let mut inner = Inner::new("Academorix".into(), true, ShellPrefs::default());
    if signed_in {
      inner.state.signed_in = true;
      inner.state.enabled = ["new-athlete", "today", "reception"].map(String::from).into();
      inner.state.academies = vec![
        Academy { id: "ten_1".into(), label: "Falcons".into(), current: true },
        Academy { id: "ten_2".into(), label: "Eagles".into(), current: false },
      ];
    }
    inner
  }

  fn ids(rows: &[Row]) -> Vec<String> {
    rows
      .iter()
      .flat_map(|r| match r {
        Row::Item { id, .. } | Row::Check { id, .. } => vec![(*id).to_string()],
        Row::Text { id, .. } => vec![id.clone()],
        Row::Submenu { rows, .. } => ids(rows),
        _ => vec![],
      })
      .collect()
  }

  #[test]
  fn no_top_level_menu_is_ever_empty() {
    for signed_in in [false, true] {
      for mac in [true, false] {
        for menu in inner(signed_in).window_menu(mac) {
          assert!(
            menu.rows.iter().any(Row::usable),
            "{} has nothing usable (signed in: {signed_in}, mac: {mac})",
            menu.id
          );
          assert_ne!(menu.rows.first(), Some(&Row::Separator), "{}", menu.id);
          assert_ne!(menu.rows.last(), Some(&Row::Separator), "{}", menu.id);
        }
      }
    }
  }

  #[test]
  fn signed_out_offers_nothing_that_needs_a_session() {
    let mut out = inner(false);
    // Even if the page had enabled something earlier.
    out.state.enabled.insert("new-athlete".into());
    let menus = out.window_menu(true);
    assert!(!menus.iter().any(|m| m.id == "menu-go"), "Go is hidden, not empty");
    let all: Vec<String> = menus.iter().flat_map(|m| ids(&m.rows)).collect();
    for id in ["new-athlete", "sign-out", "palette", "search", "today", "toggle-sidebar"] {
      assert!(!all.contains(&id.to_string()), "{id} is offered signed out");
    }
    let help = menus.iter().find(|m| m.id == "menu-help").expect("Help");
    assert!(help.rows.contains(&Row::item("help-site")));
    assert!(help.rows.contains(&Row::item("whats-new")), "DESK-2: What's New in Help");
    assert!(help.rows.contains(&Row::Item { id: "shortcuts", enabled: false }));
    let tray = ids(&out.tray_menu(SystemTime::now()));
    assert_eq!(tray, [TRAY_OPEN, "sign-in", "open-at-login", "check-updates"]);
    assert!(out.dock_menu().is_empty());
  }

  #[test]
  fn signed_in_menus_follow_what_the_page_enabled() {
    let on = inner(true);
    let menus = on.window_menu(true);
    let go = menus.iter().find(|m| m.id == "menu-go").expect("Go");
    assert_eq!(
      ids(&go.rows),
      ["palette", "search", "assistant", "today", "reception", "academy:ten_1", "academy:ten_2"]
    );
    assert!(!ids(&go.rows).contains(&"kiosk".to_string()), "not enabled by the page");
    let tray = on.tray_menu(SystemTime::now());
    assert_eq!(tray.first(), Some(&Row::Text { id: "tray-header".into(), label: "Falcons".into(), enabled: false }));
    assert!(ids(&tray).contains(&"mute-hour".to_string()));
    assert_eq!(on.dock_menu().first(), Some(&Row::item("search")));
  }

  #[test]
  fn pausing_notifications_ticks_one_row_and_expires() {
    let mut on = inner(true);
    let now = SystemTime::now();
    assert!(!on.muted(now));
    on.muted_until = Some(now + Duration::from_secs(3600));
    assert!(on.muted(now));
    assert!(on.tray_menu(now).contains(&Row::Check { id: "mute-hour", checked: true }));
    assert!(on.tray_menu(now).contains(&Row::Check { id: "mute-day", checked: false }));
    assert!(!on.muted(now + Duration::from_secs(3601)));
    // 22:30 at UTC+4 is 18:30 UTC: midnight is 90 minutes away.
    let evening = UNIX_EPOCH + Duration::from_secs(18 * 3600 + 30 * 60);
    assert_eq!(
      next_local_midnight(evening, 240).duration_since(evening).unwrap(),
      Duration::from_secs(90 * 60)
    );
  }

  #[test]
  fn accelerators_come_from_the_table_and_lift_while_typing() {
    let mut on = inner(true);
    assert_eq!(on.accelerator("palette"), Some("CmdOrCtrl+K"));
    assert_eq!(on.accelerator("reload"), Some("CmdOrCtrl+R"));
    assert_eq!(on.accelerator("today"), None);
    on.typing = true;
    assert_eq!(on.accelerator("palette"), Some("CmdOrCtrl+K"), "an opener fires while typing");
    assert_eq!(on.accelerator("toggle-sidebar"), None);
    assert_eq!(on.accelerator("new-athlete"), None);
  }

  #[test]
  fn ids_from_the_page_are_narrow_and_every_item_has_a_label() {
    assert!(id_ok("new-athlete"));
    assert!(id_ok("academy:ten_01HZX"));
    assert!(!id_ok(""));
    assert!(!id_ok("a b"));
    assert!(!id_ok(&"x".repeat(MAX_ID + 1)));
    let mut seen = HashSet::new();
    for (id, label) in PAGE_ITEMS.iter().chain(SHELL_ITEMS) {
      assert!(seen.insert(*id), "{id} is listed twice");
      assert!(!label.is_empty());
    }
    for signed_in in [false, true] {
      let i = inner(signed_in);
      let rows: Vec<Row> = i.window_menu(true).into_iter().flat_map(|m| m.rows).chain(i.tray_menu(SystemTime::now())).collect();
      for id in ids(&rows) {
        let known = !default_label(&id).is_empty() || id.starts_with(ACADEMY_PREFIX) || id == "tray-header";
        assert!(known, "{id} has no label");
      }
    }
    assert_eq!(strip_mnemonic("&Register an athlete"), "Register an athlete");
    assert_eq!(landing("/legal/terms"), "https://academorix.com/legal/terms");
  }
}
