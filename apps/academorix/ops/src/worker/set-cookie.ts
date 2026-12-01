// One upstream answer's `Set-Cookie` list, as a Worker that renames or re-scopes cookies passes it on
// (ACA-2707). Two upstream cookies that differ only by `Domain` (the shared session cookie and the
// expiry identity once sent for a stale host-only copy, ADR 0014 §4) become ONE cookie once a
// Worker drops `Domain` or adds a prefix, and the browser applies the set and then the delete: the
// session is gone before the next request. So a Worker never sends a set and a delete for one name
// in one answer: when the answer gives a name a value, every other header for that name (an expiry,
// an empty value) is left out. A name the answer does not set (sign-out, legacy cleanup) passes
// through unchanged.
//
// The same file lives at apps/academorix/ops/src/worker/set-cookie.ts and apps/academorix/console/src/worker/set-cookie.ts
// (each Worker bundles alone); apps/academorix/ops/src/worker/__tests__/index.test.ts keeps the two identical.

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
 * The list without a delete of any name it also sets: for a name with a value, only the headers
 * that set it are kept (in their order); every other header is kept as it is.
 */
export function withoutShadowedExpiries(
  headers: readonly string[],
  now: number = Date.now(),
): string[] {
  const live = new Set(headers.filter((h) => setsCookie(h, now)).map(cookieName));
  return headers.filter((h) => !live.has(cookieName(h)) || setsCookie(h, now));
}
