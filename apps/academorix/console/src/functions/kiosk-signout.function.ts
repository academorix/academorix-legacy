/*
 * Ending the station's session (reviews N2, P1, P2). The server answers FIRST: only once it has,
 * the device's PIN, entry note, this tab's opening marker and "station open" flag go and the sign-in page is told to offer no
 * automatic sign-in. If the server can't be reached nothing is cleared (the session is still live).
 */
import {
  clearPin,
  clearStationEntry,
  clearStationOpen,
  clearStationOpening,
  markStationSignOut,
  type LockStorage,
} from "./kiosk-lock.function";

export interface EndStationDeps {
  /** Ends the session on the server; rejects when it could not. */
  serverSignOut: () => Promise<void>;
  /** Ends the console's own copy of the session (called after the server has answered). */
  localSignOut: () => Promise<void>;
  /** Tells the desktop shell the window may close. */
  releaseWindow: () => Promise<void>;
  storage: LockStorage | null;
  /** This tab's storage (`sessionStorage`), which holds the opening marker; null when refused. */
  tabStorage?: LockStorage | null;
  /** This member's PIN record key, when there is one. */
  pinKey: string | null;
}

export async function endStationSession(deps: EndStationDeps): Promise<"ended" | "failed"> {
  try {
    await deps.serverSignOut();
  } catch {
    return "failed";
  }
  const { storage } = deps;
  if (storage) {
    if (deps.pinKey) clearPin(storage, deps.pinKey);
    clearStationEntry(storage);
    clearStationOpen(storage);
    markStationSignOut(storage);
  }
  if (deps.tabStorage) clearStationOpening(deps.tabStorage);
  await deps.releaseWindow().catch(() => undefined);
  await deps.localSignOut().catch(() => undefined);
  return "ended";
}
