// The two cookies of an authority host, both host-only (`__Host-`: Secure, Path=/, no Domain).
//
//   __Host-amx_session  the host session's token, HttpOnly. The page never reads it; the proxy turns it
//                       into `Authorization: Bearer`. The name is the console's custom-host cookie:
//                       the API never sees a cookie, so nothing depends on it.
//   __Host-amx_pkce     `state.verifier.next`, the sign-in's PKCE verifier and the page to land on,
//                       for ten minutes, cleared by the callback.

export const SESSION_COOKIE = "__Host-amx_session";
export const PKCE_COOKIE = "__Host-amx_pkce";
export const PKCE_TTL_S = 600;
/** The session cookie lasts as long as the token does, never more than this (the API ends it earlier). */
export const SESSION_MAX_S = 30 * 24 * 3600;

export function readCookie(req: Request, name: string): string | null {
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim() || null;
  }
  return null;
}

export const cookie = (name: string, value: string, maxAge: number): string =>
  `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${Math.max(0, Math.floor(maxAge))}`;

export const clearCookie = (name: string): string => cookie(name, "", 0);

/** The session cookie for a token that ends at `expiresAt`. A token that is not plain base64url is refused. */
export function sessionCookie(
  token: string,
  expiresAt: string | undefined,
  now: number = Date.now(),
): string | null {
  if (!/^[\w-]{16,256}$/.test(token)) return null;
  const left = Math.floor((Date.parse(expiresAt ?? "") - now) / 1000);
  return cookie(
    SESSION_COOKIE,
    token,
    Number.isFinite(left) && left > 0 ? Math.min(left, SESSION_MAX_S) : 3600,
  );
}
