// Academorix file contract:
// Purpose: the labels of the windows the desktop app creates; a bridge or event names the windows it serves.
// Boundary: data only. A new window (kiosk, schedule: plan R2) is added here first, then to the bridges that serve it.
// Runtime: Electron main process and scripts/gen-bridge.mjs (read as text).
// Governing contract: apps/desktop/README.md ("The bridge"), ADR 0013.

/** Every window label; the Tauri capabilities' per-window allow-lists become a bridge's `windows`. */
export type WindowLabel = "main";

export const WINDOW_LABELS: readonly WindowLabel[] = ["main"];

/** Whether `value` names one of our windows. */
export const isWindowLabel = (value: unknown): value is WindowLabel =>
  typeof value === "string" && WINDOW_LABELS.some((w) => w === value);
