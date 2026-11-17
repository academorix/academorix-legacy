/*
 * The scan state of a stored file, in the words the standard names: uploading, scanning, clean,
 * quarantined. The server's lifecycle is `pending → scanning → clean | infected | unscannable`;
 * only `clean` is ever opened. A file the scan could not read is held back like an infected one,
 * with its own wording, so a person knows to ask for a new copy.
 */
export type ServerFileStatus = "pending" | "scanning" | "clean" | "infected" | "unscannable";

export type FileScanState = "uploading" | "scanning" | "clean" | "quarantined" | "unscannable";

export type FileScanTone = "default" | "accent" | "success" | "warning" | "danger";

/** An unknown or missing status reads as still being checked: never as safe. */
export function fileScanState(status: ServerFileStatus | null | undefined): FileScanState {
  switch (status) {
    case "pending":
      return "uploading";
    case "clean":
      return "clean";
    case "infected":
      return "quarantined";
    case "unscannable":
      return "unscannable";
    default:
      return "scanning";
  }
}

/** Only a clean file opens; a quarantined or unreadable one never does. */
export function canOpenFile(state: FileScanState): boolean {
  return state === "clean";
}

/** Still moving: worth asking the server again. */
export function isFileScanSettled(state: FileScanState): boolean {
  return state === "clean" || state === "quarantined" || state === "unscannable";
}

export function fileScanTone(state: FileScanState): FileScanTone {
  switch (state) {
    case "clean":
      return "success";
    case "quarantined":
      return "danger";
    case "unscannable":
      return "warning";
    default:
      return "accent";
  }
}

/** Message keys per state (`files.scan.*`). */
export const FILE_SCAN_KEYS = {
  uploading: "files.scan.uploading",
  scanning: "files.scan.scanning",
  clean: "files.scan.clean",
  quarantined: "files.scan.quarantined",
  unscannable: "files.scan.unscannable",
} as const satisfies Record<FileScanState, string>;

/** The keys that explain what to do next for a file that cannot be opened. */
export const FILE_SCAN_HELP_KEYS = {
  uploading: "files.scan.uploadingHelp",
  scanning: "files.scan.scanningHelp",
  quarantined: "files.scan.quarantinedHelp",
  unscannable: "files.scan.unscannableHelp",
} as const satisfies Partial<Record<FileScanState, string>>;
