// Academorix file contract:
// Purpose: the console's half of the Electron app's sign-out: asks main to end the session (the sign-out rule runs there)
//          and says what happened in words that name the real cause.
// Boundary: desktop-only (DESKTOP_ONLY_SOURCES); reads main's answer as untrusted data. The token never passes here.
// Runtime: the console inside the Electron desktop app.
// Governing contract: apps/desktop/README.md ("Signing out"); CTO "DESKTOP SIGN-OUT RULE" (28 Nov late).

import type { DesktopKey } from "./desktop-i18n.function";
import type { ElectronShell } from "./electron-shell";

/** Why the app's session is over (apps/desktop functions/end-session.function.ts). */
export type ElectronEndCause =
  | "signed_out"
  | "unknown"
  | "expired"
  | "revoked"
  | "network"
  | "server_error"
  | "no_session";

export interface ElectronEnd {
  outcome: "ended" | "wiped";
  cause: ElectronEndCause;
}

const CAUSES: readonly ElectronEndCause[] = [
  "signed_out",
  "unknown",
  "expired",
  "revoked",
  "network",
  "server_error",
  "no_session",
];

/** Main's answer to `auth.sign_out` / `auth.settle`, or null for "none" or anything unreadable. */
export function readEnd(answer: unknown): ElectronEnd | null {
  if (typeof answer !== "object" || answer === null) return null;
  const outcome: unknown = Reflect.get(answer, "outcome");
  const cause: unknown = Reflect.get(answer, "cause");
  if (outcome !== "ended" && outcome !== "wiped") return null;
  const known = CAUSES.find((c) => c === cause);
  return known ? { outcome, cause: known } : null;
}

/**
 * The words for a finished sign-out, or null when "Signed out" on the sign-in page says it all.
 * Only a real network failure says Academorix couldn't be reached; a server answer never does.
 */
export function signOutNotice(end: ElectronEnd | null): DesktopKey | null {
  if (!end) return null;
  switch (end.cause) {
    case "signed_out":
    case "no_session":
      return null;
    case "unknown":
      return "console.desktop.signOut.alreadyEnded";
    case "expired":
      return "console.desktop.signOut.expired";
    case "revoked":
      return "console.desktop.signOut.revoked";
    case "network":
      return "console.desktop.signOut.forgotOffline";
    case "server_error":
      return "console.desktop.signOut.forgotServer";
  }
}

/** Ends the app's session through main. Never throws: a refused or failed call reads as null. */
export async function endElectronSession(shell: ElectronShell): Promise<ElectronEnd | null> {
  try {
    return readEnd(await shell.invoke("auth.sign_out"));
  } catch {
    return null;
  }
}

/**
 * At launch and before a sign-in: main finishes a sign-out an earlier run left marked. It always
 * settles (never "pending"), so a new sign-in always goes ahead. Null when nothing was waiting.
 */
export async function settleElectronSession(shell: ElectronShell): Promise<ElectronEnd | null> {
  try {
    return readEnd(await shell.invoke("auth.settle"));
  } catch {
    return null;
  }
}
