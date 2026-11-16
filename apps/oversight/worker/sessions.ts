// The person's devices. Better Auth's `GET /auth/list-sessions` answers every session of the account,
// each with its `token` (a bearer: the auth host's own session included) and no way to tell which one is
// the caller's. A page must never hold those tokens, so this host answers the three device calls itself,
// in the shapes of the Oversight contract (`MySession`), from the API's calls made with the host session:
//
//   GET  /api/auth/list-sessions         this authority's sessions of the person: opaque `id` (the session's
//                                        own id, never its token), `current`, method, device, times
//   POST /api/auth/revoke-session        { token: <id> }: ends that one; the current one is a sign-out
//   POST /api/auth/revoke-other-sessions ends this authority's other sessions, never the sign-in host's:
//                                        Better Auth's own route deletes every other session of the
//                                        account, which ends the parent of this one and so this one too
//                                        (seen on the local instance, 16 Nov: the caller got 401 afterwards)
//
// Both revoke calls are recorded by the API as `session.revoked`.

import { clearCookie, SESSION_COOKIE } from "./cookies.ts";
import { deviceOf } from "./device.ts";

interface ApiSession {
  id: string;
  token: string;
  createdAt: string;
  updatedAt?: string;
  expiresAt: string;
  userAgent?: string | null;
  signInMethod?: string | null;
  realmKind?: string | null;
  realmId?: string | null;
  lastActiveAt?: string | null;
}

const json = (status: number, body: unknown, extra: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...extra },
  });

const authHeaders = (token: string) => ({
  authorization: `Bearer ${token}`,
  "content-type": "application/json",
  "x-oversight-request": "1",
});

/** Every session of the account as the API lists it, or the API's own refusal (a 401 says why). */
async function listAll(
  token: string,
  api: string,
  f: typeof fetch,
): Promise<{ rows: ApiSession[] } | { refusal: Response }> {
  const res = await f(`${api}/auth/list-sessions`, { headers: authHeaders(token) });
  if (!res.ok) {
    const body = await res.text();
    return {
      refusal: new Response(body, {
        status: res.status === 401 ? 401 : 503,
        headers: { "content-type": "application/json", "cache-control": "no-store" },
      }),
    };
  }
  const rows = (await res.json().catch(() => null)) as unknown;
  return Array.isArray(rows) ? { rows: rows as ApiSession[] } : { refusal: unavailable() };
}

const unavailable = (): Response =>
  json(503, { code: "unavailable", message: "try again", details: null });

/** This authority's sessions of the account, and which one is the caller's. */
export function ofThisRealm(
  rows: readonly ApiSession[],
  token: string,
): { current: ApiSession; sessions: ApiSession[] } | null {
  const current = rows.find((r) => r.token === token);
  if (!current?.realmKind || !current.realmId) return null;
  return {
    current,
    sessions: rows.filter(
      (r) => r.realmKind === current.realmKind && r.realmId === current.realmId,
    ),
  };
}

export function mySession(s: ApiSession, current: boolean, userAgent?: string | null) {
  return {
    id: s.id,
    current,
    method: s.signInMethod === "sso" ? "sso" : "passkey",
    // The sign-in host's exchange is made by the Worker, so a host session records no browser: the one
    // browser the Worker can name is the caller's own, from this very request.
    device: deviceOf(current ? (userAgent ?? s.userAgent) : s.userAgent),
    signedInAt: s.createdAt,
    lastSeenAt: s.lastActiveAt ?? s.updatedAt ?? s.createdAt,
    expiresAt: s.expiresAt,
  };
}

async function revokeByToken(target: string, via: string, api: string, f: typeof fetch) {
  const res = await f(`${api}/auth/revoke-session`, {
    method: "POST",
    headers: authHeaders(via),
    body: JSON.stringify({ token: target }),
  });
  return res.ok;
}

export async function deviceSessions(
  path: string,
  req: Request,
  token: string,
  api: string,
  f: typeof fetch = fetch,
): Promise<Response> {
  const all = await listAll(token, api, f);
  if ("refusal" in all) return all.refusal;
  const here = ofThisRealm(all.rows, token);
  // A session of the sign-in host, or one of another realm, is not this host's: it is not a session here.
  if (!here)
    return json(401, {
      code: "unauthenticated",
      message: "the request does not have valid authentication credentials for the operation",
      details: { fields: [{ field: "code", message: "identity_invalid_or_missing_credentials" }] },
    });
  const { current, sessions } = here;

  if (path === "/auth/list-sessions")
    return json(
      200,
      [...sessions]
        .sort(
          (a, b) =>
            Number(b.id === current.id) - Number(a.id === current.id) ||
            Date.parse(b.createdAt) - Date.parse(a.createdAt),
        )
        .map((s) => mySession(s, s.id === current.id, req.headers.get("user-agent"))),
    );

  if (path === "/auth/revoke-other-sessions") {
    let revoked = 0;
    for (const s of sessions)
      if (s.id !== current.id && (await revokeByToken(s.token, token, api, f))) revoked += 1;
    return json(200, { revoked });
  }

  // revoke-session { token: <id> }
  const body = (await req.json().catch(() => null)) as { token?: unknown } | null;
  const wanted = typeof body?.token === "string" ? body.token : "";
  const target = sessions.find((s) => s.id === wanted);
  // Another person's, an ended and an unknown handle all answer the same.
  if (!target)
    return json(404, {
      code: "not_found",
      message: "not found",
      details: { fields: [{ field: "code", message: "oversight_not_found" }] },
    });
  if (target.id === current.id) {
    const out = await f(`${api}/auth/sign-out`, {
      method: "POST",
      headers: authHeaders(token),
      body: "{}",
    });
    if (!out.ok) return json(503, { code: "unavailable", message: "try again", details: null });
    return json(
      200,
      { sessionId: target.id, current: true },
      { "set-cookie": clearCookie(SESSION_COOKIE) },
    );
  }
  if (!(await revokeByToken(target.token, token, api, f))) return unavailable();
  return json(200, { sessionId: target.id, current: false });
}
