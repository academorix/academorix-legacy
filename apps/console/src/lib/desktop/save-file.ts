import { IS_DESKTOP_BUILD, invoke } from "./runtime.ts";

/*
 * Saving a generated file (CSV, JSON, PNG, SVG, a text of backup codes). One door for every
 * export in the console:
 *
 *   web      an <a download> on an object URL: nothing leaves the device.
 *   desktop  a native "Save as" dialog (Rust `save_file`, `tauri-plugin-dialog`) and a write to the
 *            path the member picked — a webview has no download bar, and the app holds no
 *            filesystem permission beyond the one file the member chose.
 *
 * Neither path keeps a copy: the bytes exist only for the length of the call.
 */

/** Window events the desktop shell turns into toasts (it owns the translated words). */
export const FILE_SAVED_EVENT = "academorix:file-saved";
export const FILE_SAVE_FAILED_EVENT = "academorix:file-save-failed";

/** Biggest file the desktop bridge carries (the bytes cross it base64-encoded). */
export const MAX_SAVE_BYTES = 50 * 1024 * 1024;

/** A file name with no path separators or control characters (the dialog proposes it). */
export function safeFileName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const clean = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").trim();
  return clean.slice(0, 120) || "file";
}

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function browserDownload(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/**
 * Save `data` as `filename`. Resolves `true` when a file was written (web: the download started),
 * `false` when the member closed the dialog. Never throws: a failure raises
 * `FILE_SAVE_FAILED_EVENT` so the shell can say so.
 */
export async function saveFile(
  filename: string,
  data: Blob | string,
  type = "application/octet-stream",
): Promise<boolean> {
  const name = safeFileName(filename);
  const blob = typeof data === "string" ? new Blob([data], { type }) : data;
  if (!IS_DESKTOP_BUILD) {
    browserDownload(name, blob);
    return true;
  }
  try {
    if (blob.size > MAX_SAVE_BYTES) throw new Error("file too large");
    const saved = await invoke<boolean>("save_file", {
      filename: name,
      dataBase64: await toBase64(blob),
    });
    if (saved) window.dispatchEvent(new CustomEvent(FILE_SAVED_EVENT, { detail: { name } }));
    return saved;
  } catch {
    window.dispatchEvent(new CustomEvent(FILE_SAVE_FAILED_EVENT, { detail: { name } }));
    return false;
  }
}

/** Save the bytes behind a `data:` URL (a canvas PNG). */
export async function saveDataUrl(filename: string, dataUrl: string): Promise<boolean> {
  const blob = await (await fetch(dataUrl)).blob();
  return saveFile(filename, blob, blob.type || "application/octet-stream");
}
