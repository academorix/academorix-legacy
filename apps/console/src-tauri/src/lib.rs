mod auth;
#[cfg(target_os = "macos")]
mod dock;
mod files;
mod kiosk;
mod links;
mod live;
mod native;
mod permission;
mod prefs;
mod printing;
mod shell;
mod startup;
mod telemetry;
mod welcome;

use tauri::WebviewWindowBuilder;
use tauri_plugin_window_state::{StateFlags, WindowExt};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_log::{RotationStrategy, Target, TargetKind};

use kiosk::Kiosk;
use shell::Shell;

pub use shell::MAIN_WINDOW;

/// The updater's minisign PUBLIC key (not a secret), baked in at build time by the release
/// pipeline from `ACADEMORIX_UPDATER_PUBKEY`. A build without one (local, CI smoke) registers
/// no updater at all rather than one that can never verify a download.
fn updater_pubkey() -> Option<&'static str> {
  option_env!("ACADEMORIX_UPDATER_PUBKEY")
    .map(str::trim)
    .filter(|k| !k.is_empty())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let pubkey = updater_pubkey();
  // Rust-side error reports, with no personal data (ADR 0025); held for the whole run so a panic
  // is flushed on exit. Nothing starts in a build without a DSN.
  let _sentry = telemetry::init(&format!("console-desktop@{}", env!("CARGO_PKG_VERSION")));

  let mut builder = tauri::Builder::default()
    // Must be first: a second launch is handed to the running instance (and, with the
    // `deep-link` feature, any `academorix://` argument reaches `on_open_url` below).
    .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
      shell::focus_main(app);
    }))
    .plugin(
      tauri_plugin_log::Builder::new()
        .level(if cfg!(debug_assertions) {
          log::LevelFilter::Debug
        } else {
          log::LevelFilter::Info
        })
        .targets([
          Target::new(TargetKind::Stdout),
          Target::new(TargetKind::LogDir { file_name: None }),
        ])
        .rotation_strategy(RotationStrategy::KeepSome(5))
        .max_file_size(2_000_000)
        .build(),
    )
    // Position, size, maximised / fullscreen per window label, restored on the next launch.
    // The main window's saved state is applied in `setup` (not by the plugin as the window
    // is built), because the first-run welcome opens it compact instead (`welcome.rs`).
    .plugin(
      tauri_plugin_window_state::Builder::default()
        .skip_initial_state(MAIN_WINDOW)
        .with_filter(welcome::tracks_window_state)
        .build(),
    )
    .plugin(tauri_plugin_deep_link::init())
    // System-browser sign-in (`auth::auth_open_browser`).
    .plugin(tauri_plugin_opener::init())
    // Native notifications (driven from Rust: `native::desktop_notify`).
    .plugin(tauri_plugin_notification::init())
    // The save dialog for exports (driven from Rust: `files::desktop_save_file`).
    .plugin(tauri_plugin_dialog::init());
  // "Open at login" off macOS (macOS registers the app itself: `startup.rs`).
  #[cfg(not(target_os = "macos"))]
  let mut builder = builder.plugin(tauri_plugin_autostart::init(
    tauri_plugin_autostart::MacosLauncher::LaunchAgent,
    None::<Vec<&str>>,
  ));

  if let Some(key) = pubkey {
    builder = builder.plugin(tauri_plugin_updater::Builder::new().pubkey(key).build());
  }

  builder
    .manage(Shell::default())
    .manage(auth::SessionCache::default())
    .manage(auth::PendingSignIn::default())
    .manage(auth::EndingMark::default())
    // The live streams' WebSocket (`live.rs`; the page's side is `src/lib/desktop-socket.ts`).
    .manage(live::LiveSockets::default())
    .manage(Kiosk::default())
    // Every menu and tray click (the tray's menu events reach the app-level handler too).
    .on_menu_event(|app, event| native::on_menu_event(app, event.id().as_ref()))
    .on_window_event(|window, event| {
      kiosk::on_window_event(window, event);
      shell::on_window_event(window, event);
    })
    .invoke_handler(tauri::generate_handler![
      shell::desktop_ready,
      shell::install_update,
      auth::auth_get_token,
      auth::auth_set_token,
      auth::auth_clear_token,
      auth::auth_open_browser,
      auth::auth_set_ending,
      auth::auth_is_ending,
      live::live_connect,
      live::live_send,
      live::live_close,
      native::desktop_menu_text,
      native::desktop_set_menu_state,
      native::desktop_set_typing,
      native::desktop_set_attention,
      native::desktop_notify,
      permission::desktop_allow_notifications,
      permission::desktop_notification_state,
      permission::desktop_open_notification_settings,
      kiosk::open_kiosk,
      kiosk::open_schedule_window,
      kiosk::set_kiosk_locked,
      kiosk::exit_kiosk,
      files::desktop_save_file,
      files::desktop_print,
      printing::desktop_printers,
      printing::desktop_print_silent,
      startup::desktop_open_at_login,
      startup::desktop_set_open_at_login,
      welcome::desktop_welcome_done,
      welcome::desktop_log_opening,
      prefs::desktop_shell_prefs,
      prefs::desktop_set_shell_prefs,
      prefs::desktop_set_theme
    ])
    .setup(move |app| {
      let handle = app.handle().clone();
      live::init();
      // Each channel has its own URL scheme (`academorix`, `academorix-staging`).
      links::set_app_scheme(&app.config().identifier);

      // The window is created here (`"create": false` in tauri.conf.json) so every navigation
      // passes `allow_navigation`. window-state restores it as it is built.
      let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == MAIN_WINDOW)
        .ok_or("the main window is missing from tauri.conf.json")?;
      let shell_prefs = prefs::load(&handle);
      let nav_handle = handle.clone();
      let window_handle = handle.clone();
      // The title is the product name the person sees ("Academorix", "Academorix Staging").
      let title = app.config().product_name.clone().unwrap_or_else(|| config.title.clone());
      let builder = WebviewWindowBuilder::from_config(&handle, config)?
        .title(title)
        // Shown once it has its size and place, so it never flashes at another one.
        .visible(false)
        // Marks the app's requests, so a sign-in from it is labelled as the desktop app.
        .user_agent(&shell::user_agent(std::env::consts::OS, env!("CARGO_PKG_VERSION")))
        // The theme's own ground under the page: no white flash on launch or resize.
        .background_color(prefs::background(shell_prefs.dark))
        .on_navigation(move |url| shell::allow_navigation(&nav_handle, url))
        .on_new_window(move |url, _features| shell::new_window(&window_handle, &url));
      // Sized from the screen it opens on, centred (`welcome::default_size`); from the second
      // launch the saved state wins.
      let min = (config.min_width.unwrap_or(1024.0), config.min_height.unwrap_or(640.0));
      let (width, height) = welcome::default_size(welcome::screen(&handle), min);
      let builder = builder
        .inner_size(width, height)
        .min_inner_size(width.min(min.0), height.min(min.1))
        .center();
      // macOS: the header level with the window buttons (one switch in `shell.rs`).
      #[cfg(target_os = "macos")]
      let builder = if shell::OVERLAY_TITLE_BAR {
        builder
          .title_bar_style(tauri::TitleBarStyle::Overlay)
          .hidden_title(true)
          .initialization_script(shell::TITLE_BAR_FLAG)
      } else {
        builder
      };
      // Staging / debug builds: a launch-time override of the opening's picture delay (also for
      // Help → "Show welcome again").
      let builder = match welcome::opening_offset_script(&handle) {
        Some(script) => builder.initialization_script(script),
        None => builder,
      };
      let main = if welcome::begin(&handle) {
        // First run: the welcome, in the same window the app keeps afterwards. The saved
        // window state is not applied or recorded for this run (`welcome.rs`).
        builder
          .maximized(false)
          .fullscreen(false)
          .initialization_script(welcome::PAGE_FLAG)
          .build()?
      } else {
        let main = builder.build()?;
        // The saved position, size and maximised / fullscreen state; with none saved the
        // window keeps the default above.
        if let Err(e) = main.restore_state(StateFlags::all()) {
          log::warn!("could not restore the window state: {e}");
        }
        main
      };
      let _ = main.show();

      // An earlier build's launch agent becomes a proper login item.
      startup::tidy(&handle);

      // Application menu, tray icon, Dock menu and badge state (managed `Native`).
      native::setup(app, pubkey.is_some(), shell_prefs)?;

      // Installed Windows / Linux builds register the scheme in the installer; development
      // runs and AppImages (no installer) register it themselves.
      #[cfg(any(windows, target_os = "linux"))]
      {
        if cfg!(debug_assertions) || std::env::var_os("APPIMAGE").is_some() {
          if let Err(e) = app.deep_link().register_all() {
            log::warn!("could not register the app's URL scheme: {e}");
          }
        }
      }

      // The link that launched the app, then every later one.
      if let Ok(Some(urls)) = app.deep_link().get_current() {
        shell::open_urls(&handle, &urls);
      }
      let link_handle = handle.clone();
      app
        .deep_link()
        .on_open_url(move |event| shell::open_urls(&link_handle, &event.urls()));

      if pubkey.is_some() {
        shell::spawn_update_checks(handle);
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}
