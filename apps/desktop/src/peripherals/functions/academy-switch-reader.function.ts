// Academorix file contract:
// Purpose: `academySwitchReader`, the academy's Ops switches as main trusts them: read from the server with the session
//          in the keychain, kept for a short time for that session, and all off whenever there is no session or no
//          clear answer.
// Boundary: over injected ports (the keychain read, the member config fetch, a clock). Fails closed: no token, an error,
//           a timeout or anything but 200 is every device off, and nothing is kept. The token is compared in memory
//           only, never logged or written.
// Runtime: Electron main process.
// Governing contract: ACA-2792 (Ops switch per academy per device, off by default; the drivers refuse while it is off).

import type { AcademySwitches } from "@academorix/peripherals";

import { SWITCHES_TTL_MS } from "../constants/peripherals.constant.ts";
import { academySwitchesOf } from "./academy-switches-of.function.ts";

/** Every device off. */
const ALL_OFF: AcademySwitches = Object.freeze({});

export interface SwitchReaderDeps {
  /** The session token, or null when signed out or the keychain can't be read. */
  readToken(): Promise<string | null>;
  /** The member config read with `token`. */
  fetchConfig(token: string): Promise<{ status: number; json(): Promise<unknown> }>;
  now(): number;
}

export interface SwitchReader {
  /** The academy's switches now. */
  read(): Promise<AcademySwitches>;
  /** Forgets what was kept, so the next read asks the server. */
  forget(): void;
}

/**
 * A reader over `deps`.
 *
 * @example
 * const switches = await reader.read(); // { receiptPrinter: true, cashDrawer: false, ... } or {} (all off)
 */
export function academySwitchReader(deps: SwitchReaderDeps): SwitchReader {
  let kept: { token: string; at: number; switches: AcademySwitches } | null = null;
  return {
    async read() {
      const token = await deps.readToken();
      if (token === null) {
        kept = null;
        return ALL_OFF;
      }
      if (kept !== null && kept.token === token && deps.now() - kept.at < SWITCHES_TTL_MS)
        return kept.switches;
      kept = null;
      try {
        const res = await deps.fetchConfig(token);
        if (res.status !== 200) return ALL_OFF;
        const switches = academySwitchesOf(await res.json());
        kept = { token, at: deps.now(), switches };
        return switches;
      } catch {
        return ALL_OFF;
      }
    },
    forget() {
      kept = null;
    },
  };
}
