// Academorix file contract:
// Purpose: which of our windows a newly created window is, for desk hardware's sender, window and scan checks. Main
//          creates one kind of browser window, the main window (pages may open none: every new window is denied and
//          webviews are prevented, boot/harden-contents), so a created browser window is the main window; any other
//          kind of contents is no window of ours (null), is refused every desk hardware call and never hears a scan.
// Boundary: pure; main.ts passes the contents' type when Electron says a browser window was created. Wired beside
//           start(), so it does not read start()'s own window map; scripts/__tests__/desk-hardware-wiring.test.mjs
//           fails when main.ts creates a second kind of window, so a new window gets its own label here first.
// Runtime: Electron main process.
// Governing contract: ADR 0251 (IPC allow-list, sender and window re-check); ACA-2792 (sender + window checks).

import type { WindowLabel } from "../../constants/windows.constant.ts";

export interface CreatedWindowFacts {
  /** `webContents.getType()`: `window` for a browser window main created. */
  readonly type: string;
}

/**
 * The label of the created window, or null.
 *
 * @example
 * windowLabelOf({ type: "window" }); // "main"
 * windowLabelOf({ type: "webview" }); // null
 */
export function windowLabelOf(facts: CreatedWindowFacts): WindowLabel | null {
  return facts.type === "window" ? "main" : null;
}
