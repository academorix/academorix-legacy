// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_window_state::{StateFlags, WindowState};

fn main() {
    tauri::Builder::default()
        // Window state persistence
        .plugin(WindowState::builder()
            .with_state_flags(StateFlags::all())
            .build()
        )
        // Deep link handling (academorix://console.academorix.com/...)
        .plugin(tauri_plugin_deep_link::init())
        // Autoupdate
        .plugin(tauri_plugin_updater::Builder::new().build())
        // Single instance - prevent multiple windows
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            // Focus the main window when trying to open a second instance
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_focus();
                let _ = window.unminimize();
            }
        }))
        .setup(|app| {
            // Deep link handler
            #[cfg(desktop)]
            {
                app.deep_link().on_open_url(|event| {
                    // Handle deep links like:
                    // academorix://console.academorix.com/athletes/123
                    // amx-console://athletes/456
                    for url in event.urls() {
                        // Parse URL and navigate within the app
                        println!("Received deep link: {}", url);
                        // TODO: Send event to frontend to handle navigation
                        // app.emit("deep-link", url.to_string()).ok();
                    }
                });
            }

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
