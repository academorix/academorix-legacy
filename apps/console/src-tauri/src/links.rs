//! Which links the desktop app opens in-app, and the in-app path each one maps to.
//!
//! Three shapes arrive (OS deep link, a second launch's argv, a navigation inside the webview):
//!
//! * `academorix://athletes/ath_1?tab=medical` — the custom scheme (host slot = first segment);
//!   `academorix://console.academorix.com/athletes/ath_1` is accepted too.
//! * `https://app.academorix.com/teams`, `https://<workspace>.academorix.com/teams` (ADR 0014),
//!   and the older `https://console.academorix.com/teams` / `https://<workspace>.console.academorix.com/teams`
//!   — a console link opened or followed inside the app. A workspace host becomes the
//!   `?workspace=<slug>` hint the console already understands (`lib/workspace-host.ts`); the
//!   active academy still comes from the session, never from the link.
//! * everything else is ignored.
//!
//! Only a path (plus query) ever leaves this module — never a host, scheme or fragment — so a
//! link can steer the console to one of its own routes and nowhere else.
use tauri::Url;

/// The console hosts this build recognises: production, staging and (optionally) the apex a
/// build was made for (`VITE_CONSOLE_APEX`, the same variable the web build reads).
pub fn console_apexes() -> Vec<String> {
  let mut apexes = vec![
    "console.academorix.com".to_string(),
    "staging.console.academorix.com".to_string(),
  ];
  if let Some(extra) = option_env!("VITE_CONSOLE_APEX") {
    let extra = extra.trim().to_ascii_lowercase();
    if !extra.is_empty() && !apexes.contains(&extra) {
      apexes.push(extra);
    }
  }
  apexes
}

/// Hosts the webview itself is served from (bundled assets, `tauri dev`). Navigations here are
/// the app, not a link.
pub fn is_app_origin(url: &Url) -> bool {
  match url.scheme() {
    "tauri" | "about" | "blob" | "data" => true,
    "http" | "https" => matches!(
      url.host_str().map(str::to_ascii_lowercase).as_deref(),
      Some("tauri.localhost" | "localhost" | "127.0.0.1")
    ),
    _ => false,
  }
}

fn is_slug(label: &str) -> bool {
  let b = label.as_bytes();
  !b.is_empty()
    && b.len() <= 63
    && label.bytes().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
    && b[0] != b'-'
    && b[b.len() - 1] != b'-'
}

/// `Some(None)` = the console itself, `Some(Some(slug))` = a workspace host, `None` = not ours.
fn console_host(host: &str, apexes: &[String]) -> Option<Option<String>> {
  let host = host.to_ascii_lowercase();
  if apexes.iter().any(|a| *a == host) {
    return Some(None);
  }
  for apex in apexes {
    if let Some(label) = host.strip_suffix(&format!(".{apex}")) {
      if is_slug(label) {
        return Some(Some(label.to_string()));
      }
    }
  }
  // ADR 0014 §1–2: `app.` / `auth.` are the console; any other single label is a workspace.
  let label = host.strip_suffix(".academorix.com")?;
  match label {
    "app" | "auth" => Some(None),
    _ if is_slug(label) => Some(Some(label.to_string())),
    _ => None,
  }
}

fn safe_path(path: &str) -> bool {
  path.starts_with('/')
    && !path.starts_with("//")
    && path.len() <= 2048
    && !path.chars().any(|c| c == '\\' || c.is_control())
}

/// The in-app `path?query` for `url`, or `None` when the link isn't one of ours.
pub fn in_app_path(url: &Url) -> Option<String> {
  in_app_path_for(url, &console_apexes())
}

pub fn in_app_path_for(url: &Url, apexes: &[String]) -> Option<String> {
  let mut workspace: Option<String> = None;
  let path = match url.scheme() {
    "https" => {
      workspace = console_host(url.host_str()?, apexes)?;
      url.path().to_string()
    }
    "academorix" => {
      if url.cannot_be_a_base() {
        // academorix:athletes/1
        format!("/{}", url.path())
      } else {
        let host = url.host_str().unwrap_or("").to_ascii_lowercase();
        match console_host(&host, apexes) {
          Some(ws) => {
            workspace = ws;
            url.path().to_string()
          }
          // academorix://athletes/456 — the first segment sits in the host slot.
          None if host.is_empty() => url.path().to_string(),
          None => format!("/{host}{}", url.path()),
        }
      }
    }
    _ => return None,
  };
  let path = if path.is_empty() { "/".to_string() } else { path };
  if !safe_path(&path) {
    return None;
  }
  let mut out = path;
  let has_workspace = url.query_pairs().any(|(k, _)| k == "workspace");
  match (url.query(), workspace) {
    (Some(q), Some(slug)) if !has_workspace => out.push_str(&format!("?{q}&workspace={slug}")),
    (None, Some(slug)) => out.push_str(&format!("?workspace={slug}")),
    (Some(q), _) if !q.is_empty() => out.push_str(&format!("?{q}")),
    _ => {}
  }
  Some(out)
}

#[cfg(test)]
mod tests {
  use super::*;

  fn p(s: &str) -> Option<String> {
    in_app_path(&Url::parse(s).unwrap())
  }

  #[test]
  fn custom_scheme_first_segment_is_the_host_slot() {
    assert_eq!(p("academorix://athletes/456"), Some("/athletes/456".into()));
    assert_eq!(p("academorix://athletes"), Some("/athletes".into()));
    assert_eq!(p("academorix://people/athletes/ath_1?tab=medical"), Some("/people/athletes/ath_1?tab=medical".into()));
    assert_eq!(p("academorix:///teams"), Some("/teams".into()));
  }

  #[test]
  fn custom_scheme_with_console_host() {
    assert_eq!(p("academorix://console.academorix.com/athletes/1?x=2"), Some("/athletes/1?x=2".into()));
  }

  #[test]
  fn console_https_links() {
    assert_eq!(p("https://console.academorix.com/teams"), Some("/teams".into()));
    assert_eq!(p("https://staging.console.academorix.com/teams"), Some("/teams".into()));
    assert_eq!(p("https://console.academorix.com"), Some("/".into()));
  }

  #[test]
  fn workspace_host_becomes_a_hint() {
    assert_eq!(p("https://elite.console.academorix.com/teams"), Some("/teams?workspace=elite".into()));
    assert_eq!(
      p("https://elite.console.academorix.com/teams?a=1"),
      Some("/teams?a=1&workspace=elite".into())
    );
    assert_eq!(
      p("https://elite.staging.console.academorix.com/"),
      Some("/?workspace=elite".into())
    );
    // a nested label is not a workspace
    assert_eq!(p("https://a.b.console.academorix.com/"), None);
    // ADR 0014: one label under the registrable domain
    assert_eq!(p("https://app.academorix.com/teams"), Some("/teams".into()));
    assert_eq!(p("https://auth.academorix.com/sign-in"), Some("/sign-in".into()));
    assert_eq!(p("https://kouta.academorix.com/teams"), Some("/teams?workspace=kouta".into()));
    assert_eq!(p("https://a.b.academorix.com/teams"), None);
  }

  #[test]
  fn foreign_and_dangerous_links_are_ignored() {
    assert_eq!(p("https://evil.example/teams"), None);
    assert_eq!(p("https://console.academorix.com.evil.example/teams"), None);
    assert_eq!(p("http://console.academorix.com/teams"), None);
    assert_eq!(p("file:///etc/passwd"), None);
    assert_eq!(p("javascript:alert(1)"), None);
    assert_eq!(p("amx-console://athletes/1"), None);
  }

  #[test]
  fn never_yields_a_protocol_relative_path() {
    assert_eq!(p("https://console.academorix.com//evil.example/x"), None);
    assert_eq!(p("academorix:////evil.example/x"), None);
  }

  #[test]
  fn app_origins() {
    for u in ["tauri://localhost/", "http://tauri.localhost/", "http://localhost:3200/x", "about:blank"] {
      assert!(is_app_origin(&Url::parse(u).unwrap()), "{u}");
    }
    assert!(!is_app_origin(&Url::parse("https://console.academorix.com/").unwrap()));
  }
}
