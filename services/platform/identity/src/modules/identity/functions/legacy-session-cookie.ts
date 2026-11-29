import type { ServerResponse } from "node:http";

/**
 * Production's session cookie became `Domain=academorix.com` on 2026-10-17 (ADR 0014 §4). A
 * browser that signed in before then still holds a host-only cookie of the same name. Both are
 * sent, the stale one first, and the server reads the stale one, so sign-in ended in "Sign-in
 * didn't create a session". The cookie is HttpOnly, so only the server can remove it: on sign-in
 * and sign-out we also send an expiry for the host-only copy (a `Set-Cookie` with no `Domain`
 * names a different cookie from the shared one, so the live cookie is untouched).
 */
const COOKIE_NAMES = [
  "__Secure-better-auth.session_token",
  "__Secure-better-auth.session_data",
  "__Secure-better-auth.dont_remember",
  // Before `useSecureCookies` was forced on, the cookies carried no prefix.
  "better-auth.session_token",
  "better-auth.session_data",
  "better-auth.dont_remember",
];

/** Routes that end in a new (or no) session: the moments the stale cookie would be in the way. */
const SESSION_ROUTES =
  /^\/auth\/(sign-in\/|sign-out|callback\/|magic-link\/verify|passkey\/verify-authentication|two-factor\/verify)/;

export function isSessionRoute(url: string): boolean {
  const path = url.split("?")[0] ?? "";
  return SESSION_ROUTES.test(path);
}

/** Expiry headers for the host-only copies. Empty unless the live cookie is domain-wide. */
export function legacyCookieExpiries(sessionCookieDomain: string): string[] {
  if (!sessionCookieDomain) return []; // the live cookie IS host-only: never expire it
  return COOKIE_NAMES.map(
    (name) =>
      `${name}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=Lax`,
  );
}

function asList(v: unknown): string[] {
  if (v === undefined || v === null) return [];
  return (Array.isArray(v) ? v : [v]).map(String);
}

type WriteHead = (...a: unknown[]) => ServerResponse;

/**
 * Adds the expiries to whatever `Set-Cookie` the handler writes (it may use `setHeader` or pass
 * headers to `writeHead`), without replacing its own cookies.
 */
export function expireLegacySessionCookies(resp: ServerResponse, expiries: string[]): void {
  if (!expiries.length) return;
  const original = resp.writeHead.bind(resp) as unknown as WriteHead;
  let done = false;
  (resp as unknown as { writeHead: WriteHead }).writeHead = (...args: unknown[]) => {
    if (!done) {
      done = true;
      const last = args[args.length - 1];
      if (Array.isArray(last)) {
        // raw header list: [name, value, name, value …]
        last.push(...expiries.flatMap((v) => ["Set-Cookie", v]));
      } else if (last && typeof last === "object") {
        const bag = last as Record<string, unknown>;
        const key = Object.keys(bag).find((k) => k.toLowerCase() === "set-cookie");
        if (key) bag[key] = [...asList(bag[key]), ...expiries];
        else resp.setHeader("Set-Cookie", [...asList(resp.getHeader("set-cookie")), ...expiries]);
      } else {
        resp.setHeader("Set-Cookie", [...asList(resp.getHeader("set-cookie")), ...expiries]);
      }
    }
    return original(...args);
  };
}
