import type { DocSessionState } from "@academorix/collaboration";

/*
 * Mobile Live Boards (spec 047 Phase 2): what the save control shows. Pure, so vitest runs it
 * without React Native.
 *
 *   off       no live session (flag off, no realtime, stream unavailable): Save + version guard
 *   live      the server persists every change; there is nothing to save by hand
 *   offline   connecting / reconnecting; edits stay in the local document and sync on reconnect
 */
export type BoardSaveMode = "off" | "live" | "offline";

export function boardSaveMode(state: DocSessionState | null): BoardSaveMode {
  if (!state || state.status === "unavailable") return "off";
  return state.status === "live" ? "live" : "offline";
}
