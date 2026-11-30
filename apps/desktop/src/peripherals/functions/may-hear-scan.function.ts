// Academorix file contract:
// Purpose: whether the focused window may hear a scan: it is focused, it is one of our windows that the scan event names,
//          and its page is the console on app://console. Scans reach the focused window only.
// Boundary: pure; the same origin and window rule as a bridge call (`admitSender`). main.ts passes the facts of the
//           focused window at the moment the scan ends.
// Runtime: Electron main process.
// Governing contract: ACA-2792 (scans reach the FOCUSED window only, as a `peripherals.scan` event); ADR 0251.

import type { WindowLabel } from "../../constants/windows.constant.ts";
import { admitSender } from "../../functions/check-sender.function.ts";

export interface FocusedWindowFacts {
  /** Whether the window has the keyboard focus now. */
  readonly focused: boolean;
  /** The URL of the page in it; null when it is gone. */
  readonly pageUrl: string | null;
  /** Which of our windows it is; null for any other. */
  readonly window: WindowLabel | null;
}

/** The name the rule is checked under. */
const SCAN = "peripherals.scan";

/**
 * True when the scan may be sent to this window.
 *
 * @example
 * mayHearScan({ focused: true, pageUrl: "app://console/desk", window: "main" }, ["main"]); // true
 * mayHearScan({ focused: false, pageUrl: "app://console/desk", window: "main" }, ["main"]); // false
 */
export function mayHearScan(
  facts: FocusedWindowFacts,
  eventWindows: readonly WindowLabel[],
): boolean {
  if (!facts.focused) return false;
  const admitted = admitSender(
    { frameUrl: facts.pageUrl, isMainFrame: true, window: facts.window },
    SCAN,
    { [SCAN]: eventWindows },
  );
  return admitted !== null;
}
