// Academorix file contract:
// Purpose: `deskSessionToken`, the session token desk hardware reads the academy's Ops switches with. It fails closed
//          like the console's token port (CTO launch fix r2, functions/session-wiring.function.ts): while a sign-out is
//          marked "to be ended", or the marker can't be read, there is no token, so every device is off and main never
//          asks the server with a session that is being ended.
// Boundary: pure over an injected keychain view (main passes its sessionKeychain); never logs, keeps or writes the token.
// Runtime: Electron main process.
// Governing contract: ACA-2792 (Ops switch per academy per device, fails closed); README "Signing out" and
//                     "Desk hardware".

/** The part of the session keychain the desk reads. */
export interface DeskTokenKeychain {
  readonly token: {
    /** The token, or null when there is none or the keychain can't be read. */
    get(): Promise<string | null>;
  };
  readonly ending: {
    /** True unless the "to be ended" marker is surely absent or cleared (a marker that can't be read counts). */
    held(): Promise<boolean>;
  };
}

/**
 * The desk's token read over `keychain`: null while a sign-out is marked.
 *
 * @example
 * const readToken = deskSessionToken(keychain);
 * await readToken(); // "token…", or null when signed out or a sign-out is marked
 */
export function deskSessionToken(keychain: DeskTokenKeychain): () => Promise<string | null> {
  return async () => {
    if (await keychain.ending.held()) return null;
    return keychain.token.get();
  };
}
