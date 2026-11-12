//! The macOS Dock menu (right-click the Dock icon): the console's quick actions.
//!
//! Tauri 2 has no API for a Dock menu, so this small module talks to AppKit through `objc2`
//! (the same crates tao and muda already use). How it works:
//!
//! * AppKit asks the application delegate for the menu each time the Dock icon is
//!   right-clicked (`applicationDockMenu:`). tao owns the delegate and does not implement that
//!   method, so `install` adds it to the delegate's class once. If a later tao implements it,
//!   `install` leaves it alone and logs that the Dock menu is tao's.
//! * `set_rows` builds an `NSMenu` from plain rows `(id, label, enabled)`. Each `NSMenuItem`
//!   carries its row's index as its `tag` and sends `dockItem:` to one `DockTarget` object.
//! * A click looks the id up by that index and hands it to the handler given to `install`
//!   (`native::on_menu_event`), so a Dock item runs exactly what the same menu item runs.
//!
//! Everything here runs on the main thread: `install` is called from Tauri's `setup`,
//! `set_rows` hops there with `run_on_main_thread`, and AppKit calls back there. The menu,
//! the target and the ids live in a thread-local for that reason (they are not `Send`).
//! The Dock adds its own rows (Options, Show All Windows, Hide, Quit) under ours.
use std::cell::RefCell;
use std::ffi::c_char;
use std::sync::OnceLock;

use objc2::rc::Retained;
use objc2::runtime::{AnyClass, AnyObject, Imp, Sel};
use objc2::{define_class, msg_send, sel, MainThreadMarker, MainThreadOnly};
use objc2_app_kit::{NSApplication, NSMenu, NSMenuItem};
use objc2_foundation::{NSObject, NSString};
use tauri::AppHandle;

/// One row of the Dock menu; no id means a separator.
pub struct Row {
  id: Option<String>,
  label: String,
  enabled: bool,
}

impl Row {
  pub fn item(id: &str, label: String, enabled: bool) -> Self {
    Self { id: Some(id.to_string()), label, enabled }
  }

  pub fn separator() -> Self {
    Self { id: None, label: String::new(), enabled: false }
  }
}

/// What a click runs, set once by `install`.
static ON_CLICK: OnceLock<Box<dyn Fn(&str) + Send + Sync>> = OnceLock::new();

struct Dock {
  menu: Retained<NSMenu>,
  /// Kept alive here: an `NSMenuItem` holds its target weakly.
  _target: Retained<DockTarget>,
  /// Item ids by `NSMenuItem.tag`.
  ids: Vec<String>,
}

thread_local! {
  /// Main thread only (see the module comment).
  static DOCK: RefCell<Option<Dock>> = const { RefCell::new(None) };
}

define_class!(
  // SAFETY: `NSObject` has no subclassing requirements and `DockTarget` has no `Drop`.
  #[unsafe(super(NSObject))]
  #[thread_kind = MainThreadOnly]
  #[name = "AcademorixDockTarget"]
  struct DockTarget;

  impl DockTarget {
    /// The action of every Dock item: `sender` is the `NSMenuItem` that was clicked.
    #[unsafe(method(dockItem:))]
    fn dock_item(&self, sender: &NSMenuItem) {
      clicked(sender.tag());
    }
  }
);

impl DockTarget {
  fn new(mtm: MainThreadMarker) -> Retained<Self> {
    let this = Self::alloc(mtm).set_ivars(());
    // SAFETY: `NSObject`'s `init` is the designated initialiser and takes no arguments.
    unsafe { msg_send![super(this), init] }
  }
}

fn clicked(tag: isize) {
  // The id is copied out first: the handler may rebuild the menu, which borrows `DOCK` again.
  let id = DOCK.with(|d| {
    let dock = d.borrow();
    let ids = &dock.as_ref()?.ids;
    usize::try_from(tag).ok().and_then(|i| ids.get(i).cloned())
  });
  if let (Some(id), Some(run)) = (id, ON_CLICK.get()) {
    run(&id);
  }
}

fn build(mtm: MainThreadMarker, rows: Vec<Row>) -> Dock {
  let menu = NSMenu::new(mtm);
  // We say which rows are clickable; AppKit must not enable them by looking for a responder.
  menu.setAutoenablesItems(false);
  let target = DockTarget::new(mtm);
  let mut ids = Vec::new();
  for row in rows {
    let Some(id) = row.id else {
      menu.addItem(&NSMenuItem::separatorItem(mtm));
      continue;
    };
    // SAFETY: `dockItem:` exists on `DockTarget` with exactly this signature (one object
    // argument, no return value), and `target` outlives the item: both sit in `Dock`.
    let item = unsafe {
      let item = NSMenuItem::initWithTitle_action_keyEquivalent(
        NSMenuItem::alloc(mtm),
        &NSString::from_str(&row.label),
        Some(sel!(dockItem:)),
        &NSString::new(),
      );
      let target_object: &AnyObject = &target;
      item.setTarget(Some(target_object));
      item
    };
    item.setTag(ids.len() as isize);
    item.setEnabled(row.enabled);
    menu.addItem(&item);
    ids.push(id);
  }
  Dock { menu, _target: target, ids }
}

/// The delegate method AppKit calls on a right-click of the Dock icon. Returns the menu built
/// by `set_rows`, or nil (the Dock then shows only its own rows).
extern "C-unwind" fn application_dock_menu(
  _this: &AnyObject,
  _cmd: Sel,
  _sender: *mut AnyObject,
) -> *mut NSMenu {
  DOCK.with(|d| match d.try_borrow() {
    // Borrowed, not handed over: AppKit retains what it needs and `DOCK` keeps it alive.
    Ok(dock) => dock.as_ref().map_or(std::ptr::null_mut(), |d| Retained::as_ptr(&d.menu).cast_mut()),
    Err(_) => std::ptr::null_mut(),
  })
}

/// Adds `applicationDockMenu:` to `class` unless it already answers it. Returns whether ours
/// is the one in place.
fn add_dock_method(class: &AnyClass) -> bool {
  let name = sel!(applicationDockMenu:);
  if class.instance_method(name).is_some() {
    return false;
  }
  // "@@:@": returns an object; takes self, the selector and one object (the NSApplication).
  const TYPES: *const c_char = c"@@:@".as_ptr();
  // SAFETY: the function matches `TYPES` and the C calling convention Objective-C uses for
  // methods; `class_addMethod` only adds (it never replaces an existing method), and a class
  // may gain methods after it is registered. The transmute erases the argument types, which is
  // how an `Imp` is always stored.
  unsafe {
    let imp: Imp = std::mem::transmute::<
      extern "C-unwind" fn(&AnyObject, Sel, *mut AnyObject) -> *mut NSMenu,
      Imp,
    >(application_dock_menu);
    objc2::ffi::class_addMethod(std::ptr::from_ref(class).cast_mut(), name, imp, TYPES).as_bool()
  }
}

/// Teach the application delegate to answer `applicationDockMenu:`. Call once, on the main
/// thread, after the event loop exists (Tauri's `setup`).
pub fn install(app: &AppHandle) {
  let handle = app.clone();
  let _ = ON_CLICK.set(Box::new(move |id| crate::native::on_menu_event(&handle, id)));
  let Some(mtm) = MainThreadMarker::new() else {
    return log::warn!("the Dock menu needs the main thread; left out");
  };
  let ns_app = NSApplication::sharedApplication(mtm);
  // SAFETY: `delegate` is a plain getter returning an object or nil.
  let delegate: Option<Retained<AnyObject>> = unsafe { msg_send![&*ns_app, delegate] };
  let Some(delegate) = delegate else {
    return log::warn!("no application delegate yet; the Dock menu is left out");
  };
  if !add_dock_method(delegate.class()) {
    return log::info!("the application delegate already has a Dock menu; ours is left out");
  }
  // AppKit notes which optional methods a delegate answers when the delegate is set, so set
  // the same object again now that it answers one more. `delegate` is retained for the whole
  // swap, so nothing is released in between.
  // SAFETY: `setDelegate:` takes an object or nil; the object is the delegate it already had.
  unsafe {
    let none: Option<&AnyObject> = None;
    let _: () = msg_send![&*ns_app, setDelegate: none];
    let _: () = msg_send![&*ns_app, setDelegate: &*delegate];
  }
}

/// Replace the Dock menu's rows (an empty list leaves only the Dock's own rows).
pub fn set_rows(app: &AppHandle, rows: Vec<Row>) {
  let result = app.run_on_main_thread(move || {
    let Some(mtm) = MainThreadMarker::new() else { return };
    let dock = if rows.is_empty() { None } else { Some(build(mtm, rows)) };
    DOCK.with(|d| *d.borrow_mut() = dock);
  });
  if let Err(e) = result {
    log::warn!("could not update the Dock menu: {e}");
  }
}

#[cfg(test)]
mod tests {
  use std::sync::Mutex;

  use objc2::runtime::ClassBuilder;
  use objc2::ClassType;

  use super::*;

  static CLICKS: Mutex<Vec<String>> = Mutex::new(Vec::new());

  /// One test, because `DOCK` and `ON_CLICK` are shared: build the rows, press an item the
  /// way AppKit does (send its action to its target), and ask a delegate-like object for the
  /// menu through the method `install` adds.
  #[test]
  fn rows_become_a_menu_and_a_click_runs_the_rows_id() {
    // SAFETY: the test thread stands in for the main thread; nothing else touches AppKit, and
    // an NSMenu that is never shown needs no window server.
    let mtm = unsafe { MainThreadMarker::new_unchecked() };
    let _ = ON_CLICK.set(Box::new(|id| CLICKS.lock().unwrap().push(id.to_string())));

    let dock = build(
      mtm,
      vec![
        Row::item("search", "Search".into(), true),
        Row::separator(),
        Row::item("academy:ten_1", "Falcons Academy".into(), true),
        Row::item("academy:ten_2", "Eagles Academy".into(), false),
      ],
    );
    assert_eq!(dock.menu.numberOfItems(), 4);
    assert_eq!(dock.ids, ["search", "academy:ten_1", "academy:ten_2"]);
    let third = dock.menu.itemAtIndex(2).expect("the first academy row");
    assert_eq!(third.title().to_string(), "Falcons Academy");
    assert_eq!(third.tag(), 1);
    assert!(third.isEnabled());
    assert!(!dock.menu.itemAtIndex(3).expect("the current academy").isEnabled());
    let menu_ptr = Retained::as_ptr(&dock.menu);
    DOCK.with(|d| *d.borrow_mut() = Some(dock));

    // A click: AppKit sends the item's action to its target with the item as the sender.
    let target: Retained<AnyObject> = third.target().expect("the item's target");
    let _: () = unsafe { msg_send![&*target, dockItem: &*third] };
    assert_eq!(*CLICKS.lock().unwrap(), ["academy:ten_1"]);
    // An index that is not a row is ignored.
    clicked(99);
    clicked(-1);
    assert_eq!(CLICKS.lock().unwrap().len(), 1);

    // The delegate method: added once to a class that lacks it, and it returns our menu.
    let class = ClassBuilder::new(c"AcademorixDockTestDelegate", NSObject::class())
      .expect("a fresh class name")
      .register();
    assert!(add_dock_method(class));
    assert!(!add_dock_method(class), "an existing method is never replaced");
    let delegate: Retained<AnyObject> = unsafe { msg_send![class, new] };
    let nil: *mut AnyObject = std::ptr::null_mut();
    let answered: *mut NSMenu = unsafe { msg_send![&*delegate, applicationDockMenu: nil] };
    assert_eq!(answered.cast_const(), menu_ptr);

    DOCK.with(|d| *d.borrow_mut() = None);
    let answered: *mut NSMenu = unsafe { msg_send![&*delegate, applicationDockMenu: nil] };
    assert!(answered.is_null(), "no rows, no menu of ours");
  }
}
