/**
 * Front-desk printing (backlog 3D.16). The page renders a document to PDF; in the desktop app it
 * goes straight to this computer's printer for that kind of document, with no dialog
 * (`src-tauri/src/printing.rs`). In a browser the PDF opens in the print dialog instead.
 *
 * The printer per kind is a property of the computer (the front-desk PC, the badge printer beside
 * it), not of the person, so it is kept in this device's storage only; unset = the system default.
 */
export const PRINT_KINDS = ["receipt", "badge", "slip", "invoice"] as const;
export type PrintKind = (typeof PRINT_KINDS)[number];

/** kind -> printer name; a missing kind prints on the system default printer. */
export type PrinterChoice = Partial<Record<PrintKind, string>>;

export interface Printers {
  printers: string[];
  defaultPrinter: string | null;
}

export const PRINTERS_STORAGE_KEY = "academorix.console.printers";
const MAX_NAME = 256;

type Invoke = (
  cmd: string,
  args?: unknown,
  options?: { headers: Record<string, string> },
) => Promise<unknown>;

const invoke = (): Invoke | undefined =>
  (globalThis as { __TAURI__?: { core?: { invoke?: Invoke } } }).__TAURI__?.core?.invoke;

/** Keeps known kinds with a plausible printer name; anything else is dropped. */
export function sanitizePrinterChoice(raw: unknown): PrinterChoice {
  const out: PrinterChoice = {};
  if (!raw || typeof raw !== "object") return out;
  for (const kind of PRINT_KINDS) {
    const v = (raw as Record<string, unknown>)[kind];
    if (typeof v === "string" && v.trim() && v.length <= MAX_NAME) out[kind] = v;
  }
  return out;
}

export function readPrinterChoice(): PrinterChoice {
  try {
    const s = globalThis.localStorage?.getItem(PRINTERS_STORAGE_KEY);
    return sanitizePrinterChoice(s ? JSON.parse(s) : null);
  } catch {
    return {};
  }
}

export function savePrinterChoice(choice: PrinterChoice): void {
  try {
    globalThis.localStorage?.setItem(
      PRINTERS_STORAGE_KEY,
      JSON.stringify(sanitizePrinterChoice(choice)),
    );
  } catch {
    /* storage blocked: the choice lasts for this session */
  }
}

/** This computer's printers; `null` in a browser (no silent printing there). */
export async function listPrinters(): Promise<Printers | null> {
  const call = invoke();
  if (!call) return null;
  return (await call("desktop_printers")) as Printers;
}

/** Opens a PDF in the browser's print dialog through a hidden frame. */
function printInDialog(pdf: Blob): void {
  const url = URL.createObjectURL(pdf);
  const frame = document.createElement("iframe");
  frame.hidden = true;
  frame.src = url;
  frame.addEventListener(
    "load",
    () => {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
      // The dialog holds the document while open; release it well after.
      setTimeout(() => {
        frame.remove();
        URL.revokeObjectURL(url);
      }, 60_000);
    },
    { once: true },
  );
  document.body.append(frame);
}

/**
 * Print a rendered PDF. Desktop: silently, on the printer chosen for `kind` (else the system
 * default); rejects with the shell's message when it can't (no printer, printer gone) so the
 * caller can toast it. Browser: the print dialog.
 */
export async function printDocument(kind: PrintKind, pdf: Blob): Promise<"silent" | "dialog"> {
  const call = invoke();
  if (!call) {
    printInDialog(pdf);
    return "dialog";
  }
  await call("desktop_print_silent", new Uint8Array(await pdf.arrayBuffer()), {
    headers: {
      "x-paper": kind,
      "x-printer": encodeURIComponent(readPrinterChoice()[kind] ?? ""),
    },
  });
  return "silent";
}
