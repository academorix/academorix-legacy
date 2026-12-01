import type { ServerResponse } from "node:http";

/**
 * Production's session cookie became `Domain=academorix.com` on 2026-10-17 (ADR 0014 §4). A
 * browser that signed in before then still holds a host-only cookie of the same name. Both are
 * sent, the stale one first, and the server reads the stale one, so sign-in ended in "Sign-in
 * didn't create a session". The cookie is HttpOnly, so only the server can remove it: on sign-in
 * and sign-out we also send an expiry for the host-only copy (a `Set-Cookie` with no `Domain`
 * names a different cookie from the shared one, so the live cookie is untouched).
 *
 * ACA-2707: never an expiry for a name the same response sets with a value. To a browser talking
 * to the API's host the two differ by `Domain`, but a Worker that renames or re-scopes cookies
 * (Ops keeps `__Host-ops.<name>`, host-only) turns them into ONE cookie, and the browser applies
 * the set and then the delete: the passkey-first sign-in on Ops lost its session in the very
 * answer that made it. So the expiries are matched against what the handler itself writes, at the
 * source, and no client depends on header order. A name the response does not set (sign-out, a
 * refused sign-in, a sign-in that sets other names) still gets its expiry.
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

/** A `Set-Cookie` value's name and value: the first part, split at its first `=`, trimmed. */
function pairOf(header: string): { name: string; value: string } {
  const pair = header.split(";", 1)[0] ?? "";
  const eq = pair.indexOf("=");
  return eq < 0
    ? { name: pair.trim(), value: "" }
    : { name: pair.slice(0, eq).trim(), value: pair.slice(eq + 1).trim() };
}

/** The cookie a `Set-Cookie` value names. */
export function cookieName(header: string): string {
  return pairOf(header).name;
}

/**
 * Whether a `Set-Cookie` value removes its cookie (RFC 6265 §5.3): a `Max-Age` of zero or less,
 * or, with no valid `Max-Age`, an `Expires` that is not after `now`.
 */
export function removesCookie(header: string, now: number = Date.now()): boolean {
  let maxAge: number | null = null;
  let expires: number | null = null;
  for (const part of header.split(";").slice(1)) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const key = part.slice(0, eq).trim().toLowerCase();
    const value = part.slice(eq + 1).trim();
    if (key === "max-age" && /^-?\d+$/.test(value)) maxAge = Number(value);
    else if (key === "expires") {
      const at = Date.parse(value);
      if (!Number.isNaN(at)) expires = at;
    }
  }
  if (maxAge !== null) return maxAge <= 0;
  return expires !== null && expires <= now;
}

/** Whether a `Set-Cookie` value gives its cookie a value the browser keeps. */
export function setsCookie(header: string, now: number = Date.now()): boolean {
  const { value } = pairOf(header);
  return value !== "" && value !== '""' && !removesCookie(header, now);
}

/**
 * The expiries this response may carry beside the handler's own cookies (`own`): every one whose
 * name the handler does not set with a value. A delete never follows a set of the same name.
 */
export function expiriesBeside(
  own: readonly string[],
  expiries: readonly string[],
  now: number = Date.now(),
): string[] {
  const live = new Set(own.filter((c) => setsCookie(c, now)).map(cookieName));
  return expiries.filter((e) => !live.has(cookieName(e)));
}

function asList(v: unknown): string[] {
  if (v === undefined || v === null) return [];
  return (Array.isArray(v) ? v : [v]).map(String);
}

/** The `Set-Cookie` values in a raw header list (`[name, value, name, value …]`). */
function rawSetCookies(raw: readonly unknown[]): string[] {
  const out: string[] = [];
  for (let i = 0; i + 1 < raw.length; i += 2)
    if (String(raw[i]).toLowerCase() === "set-cookie") out.push(...asList(raw[i + 1]));
  return out;
}

/** The handler's `Set-Cookie` (`set`) followed by `extra`; untouched when there is nothing to add. */
function appendTo(resp: ServerResponse, set: string[], extra: string[]): void {
  if (extra.length) resp.setHeader("Set-Cookie", [...set, ...extra]);
}

type WriteHead = (...a: unknown[]) => ServerResponse;

/**
 * Adds the expiries to whatever `Set-Cookie` the handler writes (it may use `setHeader` or pass
 * headers to `writeHead`), without replacing its own cookies, and leaves out the expiry of any
 * name the handler sets with a value (see the file).
 */
export function expireLegacySessionCookies(
  resp: ServerResponse,
  expiries: string[],
  now: () => number = Date.now,
): void {
  if (!expiries.length) return;
  const original = resp.writeHead.bind(resp) as unknown as WriteHead;
  let done = false;
  (resp as unknown as { writeHead: WriteHead }).writeHead = (...args: unknown[]) => {
    if (!done) {
      done = true;
      const at = now();
      const set = asList(resp.getHeader("set-cookie"));
      const last = args[args.length - 1];
      if (Array.isArray(last)) {
        // raw header list: [name, value, name, value …]
        const own = [...set, ...rawSetCookies(last)];
        last.push(...expiriesBeside(own, expiries, at).flatMap((v) => ["Set-Cookie", v]));
      } else if (last && typeof last === "object") {
        const bag = last as Record<string, unknown>;
        const key = Object.keys(bag).find((k) => k.toLowerCase() === "set-cookie");
        if (key) {
          const mine = asList(bag[key]);
          bag[key] = [...mine, ...expiriesBeside([...set, ...mine], expiries, at)];
        } else appendTo(resp, set, expiriesBeside(set, expiries, at));
      } else {
        appendTo(resp, set, expiriesBeside(set, expiries, at));
      }
    }
    return original(...args);
  };
}
