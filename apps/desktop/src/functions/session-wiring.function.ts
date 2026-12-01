// Academorix file contract:
// Purpose: the session wiring main hands the auth bridges: the end-session flow, the launch's pending settle, and a
//          token port that FAILS CLOSED: a token marked "to be ended" is never handed to the page, whatever the settle
//          came to, and a fresh sign-in clears the marker (and the settle count) so a kept marker never locks it out.
// Boundary: pure wiring over an injected keychain, server-call, data-file, timer and warning ports; no value is ever
//           logged (warnings are fixed texts from pending-end.function.ts).
// Runtime: Electron main process.
// Governing contract: CTO desktop launch fix r2 (29 Nov, ACA-1201); README "Signing out"; ADR 0013 rule 4.

import {
  endSession,
  settlePendingEnd,
  type EndDeps,
  type EndResult,
} from "./end-session.function.ts";
import type { SessionKeychain } from "./keychain.function.ts";
import { pendingEnd, type PendingEnd, type SettleResult } from "./pending-end.function.ts";
import type { EndAnswer } from "./sign-out-call.function.ts";
import type { DataFilePort } from "./shell-state.function.ts";

export interface SessionWiringPorts {
  /** The real keychain (sessionKeychain over the OS keyring in main). */
  keychain: SessionKeychain;
  /** One sign-out try with the token (callDesktopSignOut over net.fetch in main). */
  callSignOut(token: string): Promise<EndAnswer>;
  /** The app's data folder (the settle count lives there). */
  files: DataFilePort;
  /** The launch settle's bound timer. */
  wait(ms: number): Promise<void>;
  /** The pause before the sign-out's one retry. */
  sleep(ms: number): Promise<void>;
  /** A fixed text only: never a token, a path, a name or an error's message. */
  warn(message: string): void;
}

export interface SessionWiring {
  /** The launch's pending settle (openThenSettle at launch). */
  pending: PendingEnd;
  /** The keychain the auth bridges get: its token port is the fail-closed one below. */
  keychain: SessionKeychain;
  /** A new sign-out by the person: a fresh settle count, then the sign-out rule. */
  endSession(): Promise<EndResult>;
  /** The page's settle before a sign-in. */
  settle(): Promise<SettleResult>;
}

export function sessionWiring(ports: SessionWiringPorts): SessionWiring {
  const { keychain } = ports;
  const endDeps: EndDeps = {
    readToken: () => keychain.token.get(),
    clear: () => keychain.clear(),
    setEnding: (on) => keychain.ending.set(on),
    getEnding: () => keychain.ending.get(),
    callSignOut: ports.callSignOut,
    sleep: ports.sleep,
  };
  // A sign-out an earlier run could not finish: settled beside the window (bounded), and failed tries are counted in a
  // value-free file so the marker can never loop (pending-end.function.ts).
  const pending = pendingEnd({
    settle: () => settlePendingEnd(endDeps),
    hasMarker: () => keychain.ending.get(),
    drop: () => keychain.clear(),
    files: ports.files,
    wait: ports.wait,
    warn: ports.warn,
  });

  return {
    pending,
    keychain: {
      ...keychain,
      token: {
        // The console's first ask waits for the launch's settle (bounded by SETTLE_TIMEOUT_MS). Whatever it came to
        // (done, timeout, failed, dropped, skipped), a token still marked "to be ended", or one whose marker can't be
        // read, is never handed to the page: it answers null and the console signs in afresh.
        get: async () => {
          await pending.launch();
          if (await keychain.ending.held()) return null;
          return keychain.token.get();
        },
        // A fresh sign-in: the new token is written first (a refused write throws and leaves the old token marked),
        // then the marker is cleared (deleted, or overwritten with the cleared value when the keychain keeps it), then
        // the settle count goes, so a dropped or skipped marker from an earlier run never locks the new session out.
        set: async (token) => {
          await keychain.token.set(token);
          await keychain.ending.unmark();
          await pending.reset();
        },
      },
    },
    endSession: async () => {
      await pending.reset();
      return endSession(endDeps);
    },
    settle: () => pending.settle(),
  };
}
