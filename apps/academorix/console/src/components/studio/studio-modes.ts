/**
 * Studio shell modes (spec 056 §23): Normal · Focus · Presentation.
 *
 * Persistence is in localStorage keyed by user id (per user, per browser).
 * This module has no React and no DOM dependency (guarded localStorage access).
 */

export const STUDIO_MODES = ["normal", "focus", "presentation"] as const;
export type StudioMode = (typeof STUDIO_MODES)[number];

/**
 * Parse an unknown value into a valid mode, defaulting to "normal".
 */
export function parseStudioMode(v: unknown): StudioMode {
  if (typeof v === "string" && STUDIO_MODES.includes(v as StudioMode)) {
    return v as StudioMode;
  }
  return "normal";
}

/**
 * Build the localStorage key for a user's studio mode preference.
 * Anonymous users share a single key.
 */
export function studioModeKey(userId: string | null): string {
  return `academorix.console.studio.mode:${userId ?? "anon"}`;
}

/**
 * Read the persisted mode for a user. Returns "normal" for unknown values
 * or when localStorage is blocked.
 */
export function readStudioMode(userId: string | null): StudioMode {
  try {
    const key = studioModeKey(userId);
    const raw = globalThis.localStorage?.getItem(key);
    return parseStudioMode(raw);
  } catch {
    return "normal";
  }
}

/**
 * Persist a user's mode preference. Silently fails when localStorage is blocked.
 */
export function writeStudioMode(userId: string | null, mode: StudioMode): void {
  try {
    const key = studioModeKey(userId);
    globalThis.localStorage?.setItem(key, mode);
  } catch {
    // storage blocked — the toggle still works for this visit
  }
}

/**
 * Layout implications of each mode.
 * - Normal: all chrome visible, sidebar expanded
 * - Focus: sidebar collapsed, panel hidden, status bar hidden
 * - Presentation: minimal chrome, fullscreen
 */
export function modeLayout(mode: StudioMode): {
  collapseSidebar: boolean;
  header: boolean;
  toolbar: boolean;
  panel: boolean;
  statusBar: boolean;
  fullscreen: boolean;
} {
  switch (mode) {
    case "focus":
      return {
        collapseSidebar: true,
        header: true,
        toolbar: true,
        panel: false,
        statusBar: false,
        fullscreen: false,
      };
    case "presentation":
      return {
        collapseSidebar: true,
        header: false,
        toolbar: false,
        panel: false,
        statusBar: false,
        fullscreen: true,
      };
    case "normal":
    default:
      return {
        collapseSidebar: false,
        header: true,
        toolbar: true,
        panel: true,
        statusBar: true,
        fullscreen: false,
      };
  }
}
