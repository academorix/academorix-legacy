//! Files and printing for the desktop console (backlog 3D.8): the native save dialog for exports
//! (CSV, PDF, PNG, SVG, JSON, text) and the native print dialog for receipts, invoices, badges,
//! pickup slips and reports.
//!
//! Like the rest of the shell, Rust owns the native pieces and the webview gets no plugin
//! permission (`capabilities/default.json` stays event-only). The page talks to two app commands
//! (the names are the contract with `src/lib/desktop.ts`):
//!
//! * `desktop_save_file` — the file's bytes are the raw request body (no JSON number array, an
//!   export can be megabytes) and the suggested name travels percent-encoded in the
//!   `x-filename` header. The OS save dialog opens; the bytes are written to the one path the
//!   person picks and nowhere else — that is the whole file-system scope. The page never names a
//!   path, so a compromised page can't write outside what the person chose. Resolves `true` when
//!   a file was written and `false` when the person cancelled the dialog.
//! * `desktop_print` — opens the OS print dialog for the page (which has mounted the document in
//!   its print root). macOS has a native webview print; elsewhere `window.print()` is invoked in
//!   the webview, which the system webviews support.
//!
//! `tauri-plugin-dialog` is the dialog; `tauri-plugin-fs` is not registered on purpose — the
//! only write this app ever does for the page is the single `std::fs::write` below, to a path the
//! OS dialog returned, and an fs plugin scope would only add a way to widen that.
use percent_encoding::percent_decode_str;
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

use crate::MAIN_WINDOW;

/// The request header carrying the suggested file name (percent-encoded UTF-8).
const HEADER_NAME: &str = "x-filename";
/// An export bigger than this is refused (a CSV of a whole academy is a few MB at most).
const MAX_FILE: usize = 64 * 1024 * 1024;
const MAX_NAME: usize = 120;

/// What the save dialog suggests: the base name only (no folders, no control characters, no
/// reserved characters), `export` when nothing usable is left.
fn file_name(raw: &str) -> String {
  let base = raw.rsplit(['/', '\\']).next().unwrap_or_default();
  let cleaned: String = base
    .chars()
    .filter(|c| !c.is_control() && !matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*'))
    .take(MAX_NAME)
    .collect();
  let cleaned = cleaned.trim().trim_start_matches('.').to_string();
  if cleaned.is_empty() {
    "export".to_string()
  } else {
    cleaned
  }
}

/// The dialog's file-type filter for a name's extension (so "Save as type" says what it is).
fn filter_for(name: &str) -> Option<(&'static str, String)> {
  let ext = name.rsplit_once('.')?.1.to_ascii_lowercase();
  let label = match ext.as_str() {
    "csv" => "CSV",
    "pdf" => "PDF",
    "png" => "PNG image",
    "svg" => "SVG image",
    "json" => "JSON",
    "txt" => "Text",
    _ => return None,
  };
  Some((label, ext))
}

/// Ask where to save and write the bytes there. `Ok(false)`: the person cancelled.
#[tauri::command]
pub async fn desktop_save_file(app: AppHandle, request: Request<'_>) -> Result<bool, String> {
  let InvokeBody::Raw(bytes) = request.body() else {
    return Err("the file's bytes are missing".into());
  };
  if bytes.len() > MAX_FILE {
    return Err("the file is too large to save".into());
  }
  let name = request
    .headers()
    .get(HEADER_NAME)
    .and_then(|v| v.to_str().ok())
    .map(|v| percent_decode_str(v).decode_utf8_lossy().into_owned())
    .unwrap_or_default();
  let name = file_name(&name);
  let bytes = bytes.clone();

  // The dialog blocks until it is answered: keep it off the async runtime's threads.
  tauri::async_runtime::spawn_blocking(move || -> Result<bool, String> {
    let mut dialog = app.dialog().file().set_file_name(name.clone());
    if let Some((label, ext)) = filter_for(&name) {
      dialog = dialog.add_filter(label, &[ext.as_str()]);
    }
    let Some(picked) = dialog.blocking_save_file() else {
      return Ok(false);
    };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    std::fs::write(&path, &bytes).map_err(|e| format!("could not write the file: {e}"))?;
    Ok(true)
  })
  .await
  .map_err(|e| e.to_string())?
}

/// Open the OS print dialog for the main window.
#[tauri::command]
pub fn desktop_print(app: AppHandle) -> Result<(), String> {
  let window = app
    .get_webview_window(MAIN_WINDOW)
    .ok_or_else(|| "the main window is not open".to_string())?;
  #[cfg(target_os = "macos")]
  {
    window.print().map_err(|e| e.to_string())
  }
  #[cfg(not(target_os = "macos"))]
  {
    window.eval("window.print()").map_err(|e| e.to_string())
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn names_are_base_names_without_reserved_characters() {
    assert_eq!(file_name("invoices.csv"), "invoices.csv");
    assert_eq!(file_name("../../etc/passwd"), "passwd");
    assert_eq!(file_name("C:\\Users\\me\\report.pdf"), "report.pdf");
    assert_eq!(file_name("a<b>:c|d?e*f\".csv"), "abcdef.csv");
    assert_eq!(file_name("  .hidden  "), "hidden");
    assert_eq!(file_name(""), "export");
    assert_eq!(file_name("///"), "export");
    assert_eq!(file_name("تقرير.csv"), "تقرير.csv");
    assert!(file_name(&"x".repeat(500)).chars().count() <= MAX_NAME);
  }

  #[test]
  fn the_filter_follows_the_extension() {
    assert_eq!(filter_for("a.CSV"), Some(("CSV", "csv".to_string())));
    assert_eq!(filter_for("a.pdf"), Some(("PDF", "pdf".to_string())));
    assert_eq!(filter_for("a.exe"), None);
    assert_eq!(filter_for("noext"), None);
  }
}
