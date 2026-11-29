// Academorix file contract:
// Purpose: ending the app's session so a failed earlier sign-out can never block a new sign-in (the Tauri staging bug).
// Boundary: pure flow over injected keychain and server-call ports; the console shows the cause's words.
// Runtime: Electron main process.
// Governing contract: CTO "DESKTOP SIGN-OUT RULE" (28 Nov late); README "Signing out"; ADR 0013 rule 4.

import type { EndAnswer } from "./sign-out-call.function.ts";

/**
 * Why the session is over:
 * - `signed_out`: the server ended it now;
 * - `unknown` / `expired` / `revoked`: the server answered there was nothing live to end: that COUNTS AS ENDED;
 * - `network`: no answer twice (one retry): the token is wiped, the server session expires on its own;
 * - `server_error`: the server failed twice: the token is wiped the same way, and the words say so
 *   (never "can't reach" for a server answer);
 * - `no_session`: there was no token to end.
 */
export type EndCause =
  | "signed_out"
  | "unknown"
  | "expired"
  | "revoked"
  | "network"
  | "server_error"
  | "no_session";

export interface EndResult {
  /** `ended`: the server confirmed or said there was nothing to end. `wiped`: forgotten without that. */
  outcome: "ended" | "wiped";
  cause: EndCause;
}

export interface EndDeps {
  readToken(): Promise<string | null>;
  /** Forgets the token and the marker (keychain). */
  clear(): Promise<void>;
  setEnding(on: boolean): Promise<void>;
  getEnding(): Promise<boolean>;
  callSignOut(token: string): Promise<EndAnswer>;
  sleep(ms: number): Promise<void>;
}

/** The pause before the one retry. */
export const RETRY_DELAY_MS = 750;

function settled(answer: EndAnswer): EndResult | null {
  if (answer.kind === "ended") return { outcome: "ended", cause: "signed_out" };
  if (answer.kind === "gone") return { outcome: "ended", cause: answer.why };
  return null;
}

/**
 * Ends the session behind the keychain token. The marker is set first, so an app quit mid-way
 * finishes at the next launch; it never outlives this call's answer. Exactly one retry on a
 * network or server failure, then the token is wiped: nothing is ever left "pending".
 */
export async function endSession(deps: EndDeps): Promise<EndResult> {
  const token = await deps.readToken();
  if (!token) {
    await deps.clear();
    return { outcome: "ended", cause: "no_session" };
  }
  await deps.setEnding(true);
  const first = await deps.callSignOut(token);
  const firstDone = settled(first);
  if (firstDone) {
    await deps.clear();
    return firstDone;
  }
  await deps.sleep(RETRY_DELAY_MS);
  const second = await deps.callSignOut(token);
  const secondDone = settled(second);
  await deps.clear();
  if (secondDone) return secondDone;
  return { outcome: "wiped", cause: second.kind === "network" ? "network" : "server_error" };
}

/**
 * At launch and before a new sign-in: finish a sign-out an earlier run left marked. `none` when
 * nothing was waiting. It always settles (ended or wiped), so a new sign-in always goes ahead.
 */
export async function settlePendingEnd(deps: EndDeps): Promise<EndResult | { outcome: "none" }> {
  if (!(await deps.getEnding())) return { outcome: "none" };
  return endSession(deps);
}
