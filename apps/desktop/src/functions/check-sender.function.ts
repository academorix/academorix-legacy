// Academorix file contract:
// Purpose: admits a bridge call only from the main frame of a window the app created, on app://console, for a key that window holds.
// Boundary: pure; main passes the facts it reads from the IPC event (sender frame, its window's label).
// Runtime: Electron main process.
// Governing contract: ADR 0251 (IPC allow-list, sender re-check); apps/desktop/README.md ("The bridge").

import { APP_ORIGIN } from "../constants/origin.constant.ts";
import type { WindowLabel } from "../constants/windows.constant.ts";
import type { BridgeContext } from "../bridges/bridge.kind.ts";

export interface SenderFacts {
  /** The URL of the frame that sent the call; null when the frame is gone. */
  frameUrl: string | null;
  /** Whether that frame is its window's main frame (never a sub-frame). */
  isMainFrame: boolean;
  /** The label of the window we created for that page; null for any other page. */
  window: WindowLabel | null;
}

function originOf(raw: string): string | null {
  try {
    const u = new URL(raw);
    return `${u.protocol}//${u.host}`;
  } catch {
    return null;
  }
}

/** The call's context, or null when it is refused (the caller logs the key name only). */
export function admitSender(
  facts: SenderFacts,
  key: string,
  allow: Readonly<Record<string, readonly WindowLabel[]>>,
): BridgeContext | null {
  if (!facts.frameUrl || !facts.isMainFrame || facts.window === null) return null;
  if (originOf(facts.frameUrl) !== APP_ORIGIN) return null;
  const windows = Object.hasOwn(allow, key) ? allow[key] : undefined;
  if (!windows || !windows.includes(facts.window)) return null;
  return { window: facts.window };
}
