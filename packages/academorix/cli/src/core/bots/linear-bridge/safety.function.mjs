// linear-bridge safety: what the bridge refuses to send, and the redaction every output line passes through.
// Rules follow team-post's refusals (land/website-a/06-team-post): no email, phone number, secret or token.
// Nothing here reads a secret; callers hand over the values to hide.
export class RefusedError extends Error {}

export const MAX_TEXT = 4000;

const SECRET_PATTERNS = [
  /xox[abprse]-[\w-]{8,}/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/,
  /github_pat_[A-Za-z0-9_]{20,}/,
  /\bsk-[A-Za-z0-9_-]{20,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\blin_(?:api|oauth)_[A-Za-z0-9]{20,}/,
  /\bst\.[A-Za-z0-9._-]{30,}/,
  /Bearer\s+[\w.~+/-]{20,}/i,
  /\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{5,}/,
];

/** Why a text may not leave the box, or null: no personal data, no secret, no token-like run. */
export function refusal(text) {
  if (typeof text !== "string" || !text.trim()) return "the text is empty";
  if (text.length > MAX_TEXT) return `the text is longer than ${MAX_TEXT} characters`;
  if (/[^\s@<>|]+@[^\s@<>|]+\.[A-Za-z]{2,}/.test(text))
    return "the text looks like an email address";
  if (
    /(?:^|[^\w.])(?:\+|00)\d[\d\s().-]{7,}\d/.test(text) ||
    /\b\d{3}[\s.-]\d{3,4}[\s.-]\d{4}\b/.test(text) ||
    /\b\d{9,15}\b/.test(text)
  )
    return "the text looks like a phone number";
  if (SECRET_PATTERNS.some((re) => re.test(text))) return "the text looks like a secret or a token";
  // a long mixed run (upper + lower + digit) outside a link is token-like; a commit hash (lower + digit) is not
  const bare = text.replace(/https?:\/\/\S+/g, " ");
  for (const run of bare.match(/[A-Za-z0-9_\-+/=]{32,}/g) ?? [])
    if (/[a-z]/.test(run) && /[A-Z]/.test(run) && /\d/.test(run))
      return "the text looks like a secret or a token";
  return null;
}

/** Throws RefusedError when `text` may not be sent. */
export function assertSendable(text) {
  const why = refusal(text);
  if (why) throw new RefusedError(why);
  return text;
}

/** A URL is sendable when it is https, has no credentials or query-string secrets, and passes the text rules. */
export function assertSendableUrl(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    throw new RefusedError("the link is not a URL");
  }
  if (u.protocol !== "https:") throw new RefusedError("the link must be https");
  if (u.username || u.password) throw new RefusedError("the link carries credentials");
  for (const k of u.searchParams.keys())
    if (/token|secret|key|password|signature|sig|auth/i.test(k))
      throw new RefusedError("the link carries a token-like query parameter");
  return assertSendable(url);
}

const MARK = "[redacted]";

/** Replace each of `secrets` (exact values) and anything token-like in `text`. Never throws. */
export function redact(text, secrets = []) {
  let s = String(text);
  for (const v of secrets) {
    if (typeof v === "string" && v.length >= 4) s = s.split(v).join(MARK);
  }
  for (const re of SECRET_PATTERNS)
    s = s.replace(new RegExp(re.source, `${re.flags.replace("g", "")}g`), MARK);
  return s;
}

/**
 * A logger whose every line passes through redact(). `secrets()` is called per line so values that
 * appear later (a fresh token) are covered too. `out` / `err` take one finished string.
 */
export function createLogger({ out, err, secrets = () => [] }) {
  const clean = (m) => redact(m, secrets());
  return {
    info: (m) => out(`${clean(m)}\n`),
    error: (m) => err(`${clean(m)}\n`),
  };
}
