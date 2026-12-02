// Academorix file contract:
// Purpose: the one server call that ends the app's session (POST /identity/desktop/sign-out) and what its answer means.
// Boundary: over an injected fetch; the token goes only in the Authorization header to the build's API origin, never logged.
// Runtime: Electron main process.
// Governing contract: services/id/identity/src/modules/identity/actions/desktop-sign-in.action.ts (signOutDesktop); README "Signing out" (CTO rule 28 Nov).

/** What the server (or the network) answered to one sign-out try. */
export type EndAnswer =
  /** The server ended the session. */
  | { kind: "ended" }
  /** The server says there is nothing of ours to end: counts as ended. */
  | { kind: "gone"; why: "unknown" | "expired" | "revoked" }
  /** The server answered with a problem of its own (5xx, a rate limit, anything else): worth one more try. */
  | { kind: "server"; status: number }
  /** No answer: offline, DNS, TLS, a timeout. Worth one more try. */
  | { kind: "network" };

export type FetchLike = (
  url: string,
  init: { method: "POST"; headers: Record<string, string>; body: string; signal: AbortSignal },
) => Promise<{ status: number; json(): Promise<unknown> }>;

const SIGN_OUT_PATH = "/identity/desktop/sign-out";
const TIMEOUT_MS = 10_000;

/** The stable error code a coded API error carries (`details.fields[{ field: "code" }]`), if any. */
export function errorCodeOf(body: unknown): string | null {
  if (typeof body !== "object" || body === null) return null;
  const details: unknown = Reflect.get(body, "details");
  if (typeof details !== "object" || details === null) return null;
  const fields: unknown = Reflect.get(details, "fields");
  if (!Array.isArray(fields)) return null;
  for (const f of fields) {
    if (typeof f !== "object" || f === null) continue;
    const message: unknown = Reflect.get(f, "message");
    if (Reflect.get(f, "field") === "code" && typeof message === "string") return message;
  }
  return null;
}

/**
 * Reads a server answer. 2xx: ended. A coded "revoked" (or 410): revoked. 401, or a coded
 * "expired": expired (the server no longer knows the token as a live session). 404, or
 * `identity_only_desktop_app_signs_out_here` (the row is already gone): unknown. Anything else is
 * the server's own problem, never a reason to say the network failed.
 */
export function classifyAnswer(status: number, body: unknown): EndAnswer {
  if (status >= 200 && status < 300) return { kind: "ended" };
  const code = errorCodeOf(body) ?? "";
  if (code.includes("revoked") || status === 410) return { kind: "gone", why: "revoked" };
  if (code.includes("expired") || status === 401) return { kind: "gone", why: "expired" };
  if (status === 404 || code === "identity_only_desktop_app_signs_out_here")
    return { kind: "gone", why: "unknown" };
  return { kind: "server", status };
}

/** One sign-out try with `token` against `apiUrl` (an origin). Never throws. */
export async function callDesktopSignOut(
  fetchFn: FetchLike,
  apiUrl: string,
  token: string,
): Promise<EndAnswer> {
  let res: { status: number; json(): Promise<unknown> };
  try {
    res = await fetchFn(`${new URL(apiUrl).origin}${SIGN_OUT_PATH}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: "{}",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return { kind: "network" };
  }
  const body = await res.json().catch(() => null);
  return classifyAnswer(res.status, body);
}
