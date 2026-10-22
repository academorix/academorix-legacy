//! Silent printing for the front desk (backlog 3D.16; decision 2026-10-16: stay on Tauri).
//!
//! The page renders a document to PDF and hands the bytes to Rust, which sends them to a named
//! printer through the OS spooler — no print dialog. Two app commands, each with its own
//! permission (`allow-desktop-printers`, `allow-desktop-print-silent`, granted by name in
//! `capabilities/default.json` and `capabilities/kiosk.json`); the page side is
//! `../src/lib/printing.ts`.
//!
//! * `desktop_printers` — the printers this computer knows and the system default.
//! * `desktop_print_silent` — raw request body = the PDF's bytes; header `x-printer` = the printer
//!   (percent-encoded; empty = the system default), header `x-paper` = `receipt` (80 mm roll),
//!   `badge` (86 × 54 mm), `slip` (A5) or `invoice` (A4).
//!
//! The printer must be one the spooler lists right now, so the page can't smuggle an option or a
//! path through the name; no shell parses it (macOS / Linux pass it as one argument, Windows
//! through an environment variable). The PDF is written to the temp dir under a random name and
//! removed afterwards — it can carry a child's name or an amount.
//!
//! macOS / Linux: CUPS (`lpstat`, `lp`), which prints PDF natively and takes the paper size.
//! Windows: `Get-Printer` and the `PrintTo` shell verb of the installed PDF handler.
use std::path::PathBuf;
use std::process::Command;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use percent_encoding::percent_decode_str;
use serde::Serialize;
use tauri::ipc::{InvokeBody, Request};

/// A receipt or an invoice is a few hundred KB; anything near this is not a front-desk document.
const MAX_PDF: usize = 16 * 1024 * 1024;
const MAX_PRINTER_NAME: usize = 256;
/// How long the temp PDF outlives the print command (Windows hands it to another app).
const CLEANUP_AFTER: Duration = Duration::from_secs(120);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Paper {
  Receipt,
  Badge,
  Slip,
  Invoice,
}

impl Paper {
  fn parse(raw: &str) -> Option<Self> {
    match raw {
      "receipt" => Some(Self::Receipt),
      "badge" => Some(Self::Badge),
      "slip" => Some(Self::Slip),
      "invoice" => Some(Self::Invoice),
      _ => None,
    }
  }

  /// The CUPS `media` option. The PDF is already rendered at this size; the option makes the
  /// driver pick the matching paper instead of scaling onto its default.
  fn cups_media(self) -> &'static str {
    match self {
      // shortcut: a fixed 80 × 297 mm page for the roll; a driver that cuts per page is fine,
      // a continuous-length receipt needs the printer's own media name once one is in use.
      Self::Receipt => "Custom.80x297mm",
      Self::Badge => "Custom.86x54mm",
      Self::Slip => "A5",
      Self::Invoice => "A4",
    }
  }
}

#[derive(Debug, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Printers {
  printers: Vec<String>,
  default_printer: Option<String>,
}

/// `lpstat -e`: one destination per line.
fn parse_lines(out: &str) -> Vec<String> {
  let mut names: Vec<String> = out
    .lines()
    .map(str::trim)
    .filter(|l| !l.is_empty() && l.len() <= MAX_PRINTER_NAME)
    .map(str::to_string)
    .collect();
  names.dedup();
  names
}

/// `LC_ALL=C lpstat -d`: `system default destination: NAME` or `no system default destination`.
fn parse_cups_default(out: &str) -> Option<String> {
  let (_, name) = out.trim().split_once("destination: ")?;
  let name = name.trim();
  (!name.is_empty()).then(|| name.to_string())
}

fn run(cmd: &mut Command) -> Result<String, String> {
  #[cfg(windows)]
  {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    cmd.creation_flags(CREATE_NO_WINDOW);
  }
  let out = cmd
    .output()
    .map_err(|e| format!("the print spooler is unavailable: {e}"))?;
  if !out.status.success() {
    let err = String::from_utf8_lossy(&out.stderr);
    return Err(format!("the print spooler refused: {}", err.trim()));
  }
  Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}

#[cfg(not(windows))]
fn list() -> Result<Printers, String> {
  // `lpstat` exits non-zero when no printer is set up at all: that is an empty list, not an error.
  let printers = run(Command::new("lpstat").arg("-e").env("LC_ALL", "C"))
    .map(|o| parse_lines(&o))
    .unwrap_or_default();
  let default_printer = run(Command::new("lpstat").arg("-d").env("LC_ALL", "C"))
    .ok()
    .and_then(|o| parse_cups_default(&o));
  Ok(Printers {
    printers,
    default_printer,
  })
}

#[cfg(windows)]
fn powershell(script: &str) -> Command {
  let mut cmd = Command::new("powershell.exe");
  cmd.args(["-NoProfile", "-NonInteractive", "-Command", script]);
  cmd
}

#[cfg(windows)]
fn list() -> Result<Printers, String> {
  let printers = parse_lines(&run(&mut powershell(
    "Get-Printer | Select-Object -ExpandProperty Name",
  ))?);
  let default_printer = run(&mut powershell(
    "(Get-CimInstance Win32_Printer -Filter 'Default=TRUE').Name",
  ))
  .ok()
  .and_then(|o| parse_lines(&o).into_iter().next());
  Ok(Printers {
    printers,
    default_printer,
  })
}

/// The printer to use: the requested one if the spooler lists it, else (empty request) the default.
fn resolve(requested: &str, known: &Printers) -> Result<String, String> {
  if requested.is_empty() {
    return known
      .default_printer
      .clone()
      .ok_or_else(|| "no printer is set up on this computer".to_string());
  }
  if known.printers.iter().any(|p| p == requested) {
    Ok(requested.to_string())
  } else {
    Err("that printer is not available on this computer".to_string())
  }
}

#[cfg(not(windows))]
fn send(printer: &str, paper: Paper, file: &std::path::Path) -> Result<(), String> {
  run(
    Command::new("lp")
      .arg("-d")
      .arg(printer)
      .arg("-o")
      .arg(format!("media={}", paper.cups_media()))
      .arg("-o")
      .arg("fit-to-page")
      .arg("--")
      .arg(file)
      .env("LC_ALL", "C"),
  )
  .map(|_| ())
}

#[cfg(windows)]
fn send(printer: &str, _paper: Paper, file: &std::path::Path) -> Result<(), String> {
  // shortcut: Windows has no built-in silent PDF print; the installed PDF handler's PrintTo verb
  // prints with the printer's own paper setting (set the roll / badge stock in its driver).
  // Upgrade to WebView2 `PrintAsync` with print settings if a front desk has no PrintTo handler.
  run(
    powershell(
      "Start-Process -FilePath $env:ACADEMORIX_PRINT_FILE -Verb PrintTo \
       -ArgumentList ('\"' + $env:ACADEMORIX_PRINTER + '\"') -WindowStyle Hidden",
    )
    .env("ACADEMORIX_PRINT_FILE", file)
    .env("ACADEMORIX_PRINTER", printer),
  )
  .map(|_| ())
}

fn temp_pdf() -> PathBuf {
  let nanos = SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .map(|d| d.as_nanos())
    .unwrap_or_default();
  std::env::temp_dir().join(format!(
    "academorix-print-{}-{nanos}.pdf",
    std::process::id()
  ))
}

fn header(request: &Request<'_>, name: &str) -> String {
  request
    .headers()
    .get(name)
    .and_then(|v| v.to_str().ok())
    .map(|v| percent_decode_str(v).decode_utf8_lossy().into_owned())
    .unwrap_or_default()
}

/// The printers on this computer and the system default.
#[tauri::command]
pub async fn desktop_printers() -> Result<Printers, String> {
  tauri::async_runtime::spawn_blocking(list)
    .await
    .map_err(|e| e.to_string())?
}

/// Print a PDF on a named printer (empty: the system default) without a dialog.
#[tauri::command]
pub async fn desktop_print_silent(request: Request<'_>) -> Result<(), String> {
  let InvokeBody::Raw(bytes) = request.body() else {
    return Err("the document's bytes are missing".into());
  };
  if bytes.is_empty() || bytes.len() > MAX_PDF {
    return Err("the document is empty or too large to print".into());
  }
  if !bytes.starts_with(b"%PDF-") {
    return Err("only a PDF document can be printed".into());
  }
  let paper = Paper::parse(&header(&request, "x-paper")).ok_or("unknown paper size")?;
  let requested = header(&request, "x-printer");
  let bytes = bytes.clone();

  tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
    let printer = resolve(&requested, &list()?)?;
    let file = temp_pdf();
    std::fs::write(&file, &bytes).map_err(|e| format!("could not prepare the document: {e}"))?;
    let sent = send(&printer, paper, &file);
    // CUPS has spooled its own copy once `lp` returns; Windows' handler opens the file later.
    let cleanup = file.clone();
    std::thread::spawn(move || {
      std::thread::sleep(if cfg!(windows) {
        CLEANUP_AFTER
      } else {
        Duration::ZERO
      });
      let _ = std::fs::remove_file(cleanup);
    });
    if let Err(e) = &sent {
      log::warn!("silent print failed: {e}");
    }
    sent
  })
  .await
  .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn paper_kinds_and_their_media() {
    assert_eq!(
      Paper::parse("receipt").map(Paper::cups_media),
      Some("Custom.80x297mm")
    );
    assert_eq!(
      Paper::parse("badge").map(Paper::cups_media),
      Some("Custom.86x54mm")
    );
    assert_eq!(Paper::parse("slip").map(Paper::cups_media), Some("A5"));
    assert_eq!(Paper::parse("invoice").map(Paper::cups_media), Some("A4"));
    assert_eq!(Paper::parse("A4"), None);
    assert_eq!(Paper::parse(""), None);
  }

  #[test]
  fn lpstat_output_is_parsed() {
    assert_eq!(
      parse_lines("Front_Desk\n\nEpson_TM_T20\n"),
      vec!["Front_Desk", "Epson_TM_T20"]
    );
    assert!(parse_lines("").is_empty());
    assert_eq!(
      parse_cups_default("system default destination: Front_Desk\n"),
      Some("Front_Desk".to_string())
    );
    assert_eq!(parse_cups_default("no system default destination\n"), None);
  }

  #[test]
  fn only_a_listed_printer_or_the_default_is_used() {
    let known = Printers {
      printers: vec!["Front_Desk".into(), "Badges".into()],
      default_printer: Some("Front_Desk".into()),
    };
    assert_eq!(resolve("Badges", &known), Ok("Badges".to_string()));
    assert_eq!(resolve("", &known), Ok("Front_Desk".to_string()));
    assert!(resolve("-o raw", &known).is_err());
    assert!(resolve("/etc/passwd", &known).is_err());
    assert!(resolve("", &Printers::default()).is_err());
  }
}
