//! Which links the desktop app opens in-app, and the in-app path each one maps to.
//!
//! Three shapes arrive (OS deep link, a second launch's argv, a navigation inside the webview):
//!
//! * `academorix://athletes/ath_1?tab=medical` — the custom scheme (host slot = first segment);
//!   `academorix://console.academorix.com/athletes/ath_1` is accepted too.
//! * `https://console.academorix.com/teams`, `https://<workspace>.academorix.com/teams` (ADR 0014),
//!   the retired `https://app.academorix.com/teams` (it 301s to `console.`; old links still open
//!   in-app) and the older `https://<workspace>.console.academorix.com/teams`
//!   — a console link opened or followed inside the app. A workspace host becomes the
//!   `?workspace=<slug>` hint the console already understands (`src/functions/workspace-host.ts`); the
//!   active academy still comes from the session, never from the link.
//! * everything else is ignored.
//!
//! Only a path (plus query) ever leaves this module — never a host, scheme or fragment — so a
//! link can steer the console to one of its own routes and nowhere else.
use std::sync::OnceLock;

use tauri::Url;

/// The production app's URL scheme (also the phone app's, on phones).
pub const PRODUCTION_SCHEME: &str = "academorix";
/// The staging app's own scheme, so the two apps installed side by side never take each
/// other's links (`tauri.staging.conf.json` registers it; the staging web console builds it).
pub const STAGING_SCHEME: &str = "academorix-staging";

/// The scheme of the channel a bundle identifier names (`app.academorix.console[.staging]`).
pub fn scheme_for(identifier: &str) -> &'static str {
  if identifier.ends_with(".staging") {
    STAGING_SCHEME
  } else {
    PRODUCTION_SCHEME
  }
}

static APP_SCHEME: OnceLock<&'static str> = OnceLock::new();

/// Called once at startup with the running app's identifier.
pub fn set_app_scheme(identifier: &str) {
  let _ = APP_SCHEME.set(scheme_for(identifier));
}

/// This app's own scheme: links of any other scheme, the other channel's included, are not ours.
pub fn app_scheme() -> &'static str {
  APP_SCHEME.get().copied().unwrap_or(PRODUCTION_SCHEME)
}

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

/// Single labels under `academorix.com` that are not the console and never a workspace: the
/// landing (`www`; the apex has no label at all), the download and media hosts, docs, help,
/// status, the API, short links (`go.`), the Ops console (`ops.`, its own session) and the other
/// hosts of the domain map (ADR 0014 §1–2). A link to one of them opens in the browser. Keep in
/// step with `RESERVED_WORKSPACE_SLUGS` (`packages/academorix/domain/src/core/platform/signup.ts`): a reserved
/// slug is never a workspace.
const NOT_THE_CONSOLE: &[&str] = &[
  "www", "downloads", "download", "media", "docs", "help", "status", "api", "staging", "cdn",
  "mail", "blog", "legal", "support", "go", "ops", "files", "assets", "static", "email",
  "webhooks", "ws", "id", "sso", "oauth", "tenants", "sites", "sites-staging", "crm", "errors",
  "oversight", "oversight-demo",
];

/// What the app does with a URL the webview wants to go to (or open in a new window).
#[derive(Debug, PartialEq, Eq)]
pub enum Link {
  /// The app itself (bundled pages, `tauri dev`): let the webview load it.
  App,
  /// A console link: show this in-app path, never load the remote page.
  Route(String),
  /// Somewhere else on the web, or a mail / phone link: hand it to the system browser.
  External,
  /// Anything else (`file:`, `javascript:`, an unknown scheme): do nothing.
  Drop,
}

/// The desktop window only ever shows the console's own routes: see `Link`.
pub fn classify(url: &Url) -> Link {
  if is_app_origin(url) {
    return Link::App;
  }
  if let Some(path) = in_app_path(url) {
    return Link::Route(path);
  }
  match url.scheme() {
    "http" | "https" if url.host_str().is_some_and(|h| !h.is_empty()) => Link::External,
    "mailto" | "tel" => Link::External,
    _ => Link::Drop,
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
  // ADR 0014 §1–2: `auth.` and the retired `app.` (old links) are the console; any other single label is a workspace,
  // except the names that are other sites of ours (the landing, downloads, docs, the API …).
  let label = host.strip_suffix(".academorix.com")?;
  match label {
    "app" | "auth" => Some(None),
    _ if NOT_THE_CONSOLE.contains(&label) => None,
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
  in_app_path_with(url, apexes, app_scheme())
}

/// `in_app_path` for an app whose own scheme is `scheme`.
pub fn in_app_path_with(url: &Url, apexes: &[String], scheme: &str) -> Option<String> {
  let mut workspace: Option<String> = None;
  let path = match url.scheme() {
    "https" => {
      workspace = console_host(url.host_str()?, apexes)?;
      url.path().to_string()
    }
    own if own == scheme => {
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
  fn the_web_consoles_open_in_the_app_link_carries_a_whole_path() {
    // `appDeepLink` in apps/academorix/console/src/functions/app-promo.ts: no host, the path as it is.
    assert_eq!(p("academorix:///people/athletes?view=all"), Some("/people/athletes?view=all".into()));
    assert_eq!(p("academorix:///"), Some("/".into()));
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
    // The retired app. host: an old link still opens in-app (the web host 301s to console.).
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

  fn c(s: &str) -> Link {
    classify(&Url::parse(s).expect("a valid test url"))
  }

  #[test]
  fn the_landing_and_other_sites_open_in_the_browser() {
    for url in [
      "https://academorix.com/book-a-demo",
      "https://www.academorix.com/pricing",
      "https://downloads.academorix.com/mac/Academorix.dmg",
      "https://docs.academorix.com/",
      "https://help.academorix.com/articles/1",
      // A short link and the Ops console are ours but never the academy console (ADR 0014 §1).
      "https://go.academorix.com/k7Qx2",
      "https://ops.academorix.com/tenants",
      "https://checkout.stripe.com/c/pay/cs_test",
      "https://apps.apple.com/app/id1",
      "http://example.com/",
      "mailto:support@academorix.com",
      "tel:+97140000000",
    ] {
      assert_eq!(c(url), Link::External, "{url}");
    }
  }

  #[test]
  fn console_links_route_in_app_and_the_apps_own_pages_load() {
    assert_eq!(c("https://console.academorix.com/teams"), Link::Route("/teams".into()));
    assert_eq!(
      c("https://elite.academorix.com/people/athletes"),
      Link::Route("/people/athletes?workspace=elite".into())
    );
    assert_eq!(c("academorix://schedule/calendar"), Link::Route("/schedule/calendar".into()));
    assert_eq!(c("tauri://localhost/sign-in"), Link::App);
    assert_eq!(c("http://localhost:3200/sign-up"), Link::App);
  }

  #[test]
  fn unknown_and_dangerous_schemes_are_dropped() {
    for url in [
      "file:///etc/passwd",
      "javascript:alert(1)",
      "ftp://example.com/x",
      "x-apple.systempreferences:com.apple.preference",
      "smb://server/share",
    ] {
      assert_eq!(c(url), Link::Drop, "{url}");
    }
  }

  #[test]
  fn our_other_hosts_are_never_a_workspace() {
    for label in NOT_THE_CONSOLE {
      let url = Url::parse(&format!("https://{label}.academorix.com/x")).unwrap();
      assert_eq!(in_app_path(&url), None, "{label}");
    }
  }

  #[test]
  fn each_channel_has_its_own_scheme_and_ignores_the_other() {
    assert_eq!(scheme_for("app.academorix.console"), "academorix");
    assert_eq!(scheme_for("app.academorix.console.staging"), "academorix-staging");
    let apexes = console_apexes();
    let with = |s: &str, scheme: &str| in_app_path_with(&Url::parse(s).unwrap(), &apexes, scheme);
    // Production.
    assert_eq!(with("academorix:///teams", PRODUCTION_SCHEME), Some("/teams".into()));
    assert_eq!(with("academorix-staging:///teams", PRODUCTION_SCHEME), None);
    // Staging.
    assert_eq!(with("academorix-staging:///teams", STAGING_SCHEME), Some("/teams".into()));
    assert_eq!(
      with("academorix-staging://athletes/456", STAGING_SCHEME),
      Some("/athletes/456".into())
    );
    assert_eq!(with("academorix:///teams", STAGING_SCHEME), None);
    // Console https links are the console's, whichever app is asked.
    assert_eq!(with("https://console.academorix.com/teams", STAGING_SCHEME), Some("/teams".into()));
  }
}
