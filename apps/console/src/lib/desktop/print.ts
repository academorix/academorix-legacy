import { IS_DESKTOP_BUILD, invoke } from "./runtime.ts";

/*
 * Printing. The web console calls `window.print()`; a Tauri webview cannot rely on it (WKWebView
 * ignores it), so the desktop build asks Rust to print the webview (`print_page`, the native print
 * dialog; "Save as PDF" lives in that dialog on every OS).
 *
 * `printDocument` prints ONE element instead of the whole console: it marks the body while the
 * dialog is open, and styles.css hides the app and shows only `.print-doc` then (the existing
 * report pages keep printing the app itself through `printPage`).
 */

/** The class on `<body>` while a single document is being printed (see styles.css). */
export const PRINTING_DOC_CLASS = "amx-printing-doc";

/** Open the print dialog for the page as it is. */
export async function printPage(): Promise<void> {
  if (IS_DESKTOP_BUILD) {
    await invoke("print_page");
    return;
  }
  window.print();
}

/** Print `root` alone (an element rendered into `document.body` with the `print-doc` class). */
export async function printDocument(root: HTMLElement | null): Promise<void> {
  if (!root) return;
  const body = document.body;
  const done = () => {
    body.classList.remove(PRINTING_DOC_CLASS);
    window.removeEventListener("afterprint", done);
  };
  body.classList.add(PRINTING_DOC_CLASS);
  window.addEventListener("afterprint", done);
  try {
    await printPage();
  } finally {
    // WKWebView and WebView2 return as soon as the dialog opens: keep the body marked for the
    // dialog's preview, and let `afterprint` (or this fallback) lift it.
    setTimeout(done, 5 * 60_000);
  }
}
