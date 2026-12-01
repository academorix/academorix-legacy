//! Rust-side error reports (backlog 3D.10), the twin of the console's webview reporting
//! (apps/academorix/help/src/internal/adr/0017-error-tracking-web.md, ADR 0008): no personal data. The DSN is public
//! configuration baked in at build time (`ACADEMORIX_DESKTOP_SENTRY_DSN`, set by CI); without it
//! nothing is initialised. No user, no IP, no server name, no request, no breadcrumbs, no
//! screenshots; paths are reduced to the file name.

use sentry::protocol::Event;
use std::borrow::Cow;

fn scrub(mut event: Event<'static>) -> Option<Event<'static>> {
  event.user = None;
  event.server_name = None;
  event.request = None;
  event.breadcrumbs = Default::default();
  event.extra.clear();
  // Messages can carry a path with the account name in it: keep the text, drop home directories.
  if let Some(msg) = event.message.as_mut() {
    *msg = redact_paths(msg);
  }
  Some(event)
}

/// `/Users/jane/x` and `C:\Users\jane\x` lose the account name.
pub fn redact_paths(text: &str) -> String {
  let mut out = String::with_capacity(text.len());
  let mut rest = text;
  while let Some(i) = ["/Users/", "/home/", "\\Users\\"]
    .iter()
    .filter_map(|p| rest.find(p).map(|at| (at, p.len())))
    .min()
  {
    let (at, len) = i;
    out.push_str(&rest[..at + len]);
    out.push_str("~");
    let after = &rest[at + len..];
    let end = after.find(|c| c == '/' || c == '\\').unwrap_or(after.len());
    rest = &after[end..];
  }
  out.push_str(rest);
  out
}

/// Start reporting when this build has a DSN. Keep the guard alive for the whole run.
pub fn init(release: &str) -> Option<sentry::ClientInitGuard> {
  let dsn = option_env!("ACADEMORIX_DESKTOP_SENTRY_DSN")?.trim();
  if dsn.is_empty() || dsn == "__unset__" {
    return None;
  }
  let environment = option_env!("ACADEMORIX_APP_ENV").unwrap_or("production");
  Some(sentry::init((
    dsn,
    sentry::ClientOptions {
      release: Some(Cow::Owned(release.to_string())),
      environment: Some(Cow::Owned(environment.to_string())),
      send_default_pii: false,
      traces_sample_rate: 0.0,
      attach_stacktrace: true,
      before_send: Some(std::sync::Arc::new(scrub)),
      before_breadcrumb: Some(std::sync::Arc::new(|_| None)),
      ..Default::default()
    },
  )))
}

#[cfg(test)]
mod tests {
  use super::redact_paths;

  #[test]
  fn account_names_are_dropped_from_paths() {
    assert_eq!(redact_paths("open /Users/jane/Desktop/a.csv failed"), "open /Users/~/Desktop/a.csv failed");
    assert_eq!(redact_paths("C:\\Users\\Sam\\x"), "C:\\Users\\~\\x");
    assert_eq!(redact_paths("/home/lee"), "/home/~");
    assert_eq!(redact_paths("nothing here"), "nothing here");
  }
}
