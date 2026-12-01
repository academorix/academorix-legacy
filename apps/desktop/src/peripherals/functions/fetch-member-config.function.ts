// Academorix file contract:
// Purpose: the one server read desk hardware makes: the member config (`GET /me/config`) of the signed-in member's active
//          academy, for the academy's Ops switches.
// Boundary: over an injected fetch (main passes Electron's net.fetch); the token goes only in the Authorization header
//           to the build's API origin, never logged. The academy comes from the session on the server (AuthData), never
//           from the page.
// Runtime: Electron main process.
// Governing contract: services/platform/config (myConfig); ACA-2792; AGENTS.md rule 10 (tenant from the session).

import { CONFIG_TIMEOUT_MS } from "../constants/peripherals.constant.ts";

/** The part of fetch this read uses. */
export type GetLike = (
  url: string,
  init: { method: "GET"; headers: Record<string, string>; signal: AbortSignal },
) => Promise<{ status: number; json(): Promise<unknown> }>;

/** The path of the member config. */
const MEMBER_CONFIG_PATH = "/me/config";

/**
 * Reads the member config with `token` from `apiUrl` (an origin).
 *
 * @example
 * const res = await fetchMemberConfig((url, init) => net.fetch(url, init), "https://api.academorix.com", token);
 * @throws when there is no answer (offline, a timeout); the caller treats that as every device off.
 */
export function fetchMemberConfig(
  fetchFn: GetLike,
  apiUrl: string,
  token: string,
): Promise<{ status: number; json(): Promise<unknown> }> {
  return fetchFn(`${apiUrl.replace(/\/+$/, "")}${MEMBER_CONFIG_PATH}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    signal: AbortSignal.timeout(CONFIG_TIMEOUT_MS),
  });
}
