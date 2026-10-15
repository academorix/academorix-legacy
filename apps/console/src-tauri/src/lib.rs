use tauri::{Manager, WebviewWindow};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_window_state::StateFlags;

const MAIN_WINDOW: &str = "main";
const CONSOLE_HOST: &str = "console.academorix.com";

fn focus(window: &WebviewWindow) {
  let _ = window.unminimize();
  let _ = window.show();
  let _ = window.set_focus();
}

/// Map `academorix://<host>/<path>`, `amx-console://<path>` or a console https link
/// to an in-app path. Anything else (other hosts, no path) is ignored.
pub fn in_app_path(url: &url::Url) -> Option<String> {
  let path = match url.scheme() {
    "https" if url.host_str() == Some(CONSOLE_HOST) => url.path().to_string(),
    "academorix" => url.path().to_string(),
    // amx-console://athletes/456 puts the first segment in the host slot
    "amx-console" => format!("/{}{}", url.host_str().unwrap_or(""), url.path()),
    _ => return None,
  };
  if !path.starts_with('/') || path.starts_with("//") {
    return None;
  }
  let mut out = path;
  if let Some(q) = url.query() {
    out.push('?');
    out.push_str(q);
  }
  Some(out)
}

fn open_urls(app: &tauri::AppHandle, urls: &[url::Url]) {
  let Some(window) = app.get_webview_window(MAIN_WINDOW) else { return };
  for url in urls {
    if let Some(path) = in_app_path(url) {
      // serde_json quoting makes the path a safe JS string literal.
      let js = format!(
        "window.location.assign({})",
        serde_json::to_string(&path).unwrap_or_default()
      );
      let _ = window.eval(&js);
      focus(&window);
    } else {
      log::warn!("ignored deep link: {}", url.scheme());
    }
  }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    // Must be first: a second launch (or a deep link) is forwarded to the running instance.
    .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
      if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        focus(&window);
      }
      let urls: Vec<url::Url> = args.iter().filter_map(|a| url::Url::parse(a).ok()).collect();
      open_urls(app, &urls);
    }))
    .plugin(
      tauri_plugin_log::Builder::default()
        .level(log::LevelFilter::Info)
        .build(),
    )
    .plugin(
      tauri_plugin_window_state::Builder::default()
        .with_state_flags(StateFlags::all())
        .build(),
    )
    .plugin(tauri_plugin_deep_link::init())
    .plugin(tauri_plugin_updater::Builder::new().build())
    .setup(|app| {
      let handle = app.handle().clone();
      app.deep_link().on_open_url(move |event| open_urls(&handle, &event.urls()));
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
  use super::in_app_path;
  use url::Url;

  fn p(s: &str) -> Option<String> {
    in_app_path(&Url::parse(s).unwrap())
  }

  #[test]
  fn maps_known_links() {
    assert_eq!(p("academorix://console.academorix.com/athletes/1?x=2"), Some("/athletes/1?x=2".into()));
    assert_eq!(p("amx-console://athletes/456"), Some("/athletes/456".into()));
    assert_eq!(p("https://console.academorix.com/teams"), Some("/teams".into()));
  }

  #[test]
  fn rejects_foreign_links() {
    assert_eq!(p("https://evil.example/teams"), None);
    assert_eq!(p("file:///etc/passwd"), None);
  }
}
