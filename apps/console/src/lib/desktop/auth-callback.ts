/*
 * What the desktop app reads when the system browser hands the sign-in back (docs/adr/0023).
 * Pure: no imports, so the Node test runner loads it as is.
 *
 * The browser page opens `academorix://auth/callback?code=…&state=…`. The shell (src-tauri
 * `links.rs`) turns every link into an in-app path, so the page sees `/auth/callback?code=…&state=…`
 * as a route; nothing here trusts it: the values must be well-formed and `state` must be the one
 * this app started (`claimCallback`), or the link is ignored.
 */

const CODE = /^[A-Za-z0-9_-]{43}$/;
const STATE = /^[A-Za-z0-9_-]{16,128}$/;

/** A well-formed one-time code and state from a query string, or null. */
export function readAuthCallback(search: string): { code: string; state: string } | null {
  const q = new URLSearchParams(search);
  const code = q.get("code") ?? "";
  const state = q.get("state") ?? "";
  return CODE.test(code) && STATE.test(state) ? { code, state } : null;
}
