// Academorix file contract:
// Purpose: the menu bar's "today" model the console sends (launcher.set_today): words already translated, paths in-app.
// Boundary: data only; checked by functions/today-model.function.ts. No child's name: sessions name their team.
// Runtime: Electron main process.
// Governing contract: ACA-1201 (K2 launcher); AGENTS.md PII row "Desktop app on the device"; README "The launcher".

export interface TodayItem {
  /** Stable within one model (a session's public id, "alerts"). */
  id: string;
  label: string;
  /** The console route a click opens. */
  path: string;
}

export interface TodaySection {
  heading: string;
  items: readonly TodayItem[];
  /** Shown (disabled) when `items` is empty; null for none. */
  empty: string | null;
}

export interface TodayModel {
  /** False: no menu bar icon and no global shortcut (the academy's flag is off, or signed out). */
  enabled: boolean;
  tooltip: string;
  sections: readonly TodaySection[];
  /** "Open the launcher" (runs the K1 palette). */
  openLauncher: string;
  /** "Show Academorix". */
  openApp: string;
}

/** One row of the native menu, before Electron's Menu is built from it. */
export type TrayEntry =
  | { kind: "heading"; label: string }
  | { kind: "note"; label: string }
  | { kind: "item"; id: string; label: string; action: TrayAction; shortcut: boolean }
  | { kind: "separator" };

export type TrayAction =
  | { kind: "navigate"; path: string }
  | { kind: "palette" }
  | { kind: "show" }
  /** A command the console's modules placed in the menu bar (ACA-2856): only its id goes back, as `menu:command`. */
  | { kind: "command"; id: string };

/** A command placed in the menu bar: its id and the console's word (from `menu.set_commands`, already checked). */
export interface TrayCommand {
  id: string;
  label: string;
}
