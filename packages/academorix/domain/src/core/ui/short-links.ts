/*
 * Short links + QR (backlog 11.7), slice 1: the pure rules the service and the console share.
 * Signing (HMAC) lives in the service; nothing here touches a secret, a clock or a database.
 */

/** What a short link may carry in its UTM query, in the one house convention. */
export interface UtmParams {
  /** Where the link is placed: `qr`, `whatsapp`, `email`, `poster`. */
  source: string;
  /** The medium class: `print`, `social`, `message`, `email`. */
  medium: string;
  /** The campaign slug, lowercase `a-z0-9-`. */
  campaign: string;
  content?: string;
}

const UTM_SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** `url` with the UTM convention applied (existing utm_* keys replaced); throws on a bad slug. */
export function withUtm(url: string, utm: UtmParams): string {
  const u = new URL(url);
  const set: Record<string, string | undefined> = {
    utm_source: utm.source,
    utm_medium: utm.medium,
    utm_campaign: utm.campaign,
    utm_content: utm.content,
  };
  for (const [k, v] of Object.entries(set)) {
    u.searchParams.delete(k);
    if (v === undefined) continue;
    if (!UTM_SLUG.test(v)) throw new Error(`${k} must be 1-40 chars of a-z, 0-9 or "-"`);
    u.searchParams.set(k, v);
  }
  return u.toString();
}

export type ShortLinkStatus = "active" | "expired" | "revoked";

/** Revocation wins over expiry; a link with no expiry never expires. */
export function shortLinkStatus(
  link: { expiresAt: Date | null; revokedAt: Date | null },
  now: Date,
): ShortLinkStatus {
  if (link.revokedAt) return "revoked";
  if (link.expiresAt && link.expiresAt.getTime() <= now.getTime()) return "expired";
  return "active";
}

/**
 * The only thing a scan records: the UTC day. No IP, user agent, device or user id — so scan
 * counts can never identify a person. Rows are (link, day) counters.
 */
export const scanDay = (at: Date): string => at.toISOString().slice(0, 10);

/** Only http(s) targets may be shortened (no `javascript:` / `data:` redirects). */
export function isShortenableTarget(url: string): boolean {
  try {
    const p = new URL(url).protocol;
    return p === "https:" || p === "http:";
  } catch {
    return false;
  }
}

/*
 * Row 20.21: where short links are used. Owner decision (owner-asks 2026-10-17 §8): SMS, WhatsApp,
 * push and QR only — email keeps full branded links (shorteners hurt deliverability).
 */
export const SHORT_LINK_CHANNELS = ["sms", "whatsapp", "push", "qr"] as const;
export type ShortLinkChannel = (typeof SHORT_LINK_CHANNELS)[number];

export const isShortLinkChannel = (c: string): c is ShortLinkChannel =>
  (SHORT_LINK_CHANNELS as readonly string[]).includes(c);

/** A public short code: 10 base62 characters (~59 bits), so codes can't be walked. */
export const SHORT_CODE_LENGTH = 10;
/**
 * A secure short code (#15): 22 base62 characters (~131 bits) for a link whose target carries a
 * secret (a pay link's one-time token, an invite, a sign link), so the code is as hard to guess as
 * the token behind it.
 */
export const SECURE_SHORT_CODE_LENGTH = 22;

export const isShortCode = (s: string): boolean => /^(?:[A-Za-z0-9]{10}|[A-Za-z0-9]{22})$/.test(s);

/**
 * Only our own hosts may sit behind a short link, so `go.<apex>` can never become an open
 * redirect. `apex` is the product's domain (`academorix.com`); `localhost` is allowed for dev.
 */
export function isAllowedShortTarget(url: string, apex: string): boolean {
  if (!isShortenableTarget(url)) return false;
  const host = new URL(url).hostname.toLowerCase();
  return host === apex || host.endsWith(`.${apex}`) || host === "localhost";
}

/** A message body with its short link on its own last line (SMS / WhatsApp text). */
export const withShortLink = (body: string, link: string | null): string =>
  link ? `${body.trimEnd()}\n${link}` : body;

/*
 * ACA-2952 trace leak f2 (CTO 1 Dec 2026, under the owner-away rule): a short-link code that ONLY
 * redirects to a public target and grants no data or session is a NAME, not a credential, so it may
 * ride the URL path (`/go/<code>`, `/go/l/<code>`). A code whose target carries a secret (a pay,
 * invite, sign or recovery token) is a CAPABILITY: it is always a secure code, and its link carries
 * it in the FRAGMENT (`go.<apex>/#c=<code>`), never the path. `shortTargetCarriesSecret` decides,
 * whatever the caller said, so a staff member shortening a token link by hand gets a secure code too
 * (notifications), or a refusal (marketing, whose links are for printed QR codes and campaigns).
 */

/** Query keys that name a credential in a target URL (case-insensitive). */
const SECRET_QUERY_KEYS =
  /^(?:t|s|c|k|token|code|key|secret|sig|signature|otp|pin|ticket|auth|jwt|hash|nonce)$|token|secret|signature|password|passcode|apikey|api_key|credential/i;

/** Path prefixes of our pages whose address holds a credential. */
const SECRET_PATHS =
  /^\/(?:pay|join|invite|i|s|sign|security\/wasnt-me|reset-password|email\/undo|ai\/approve|connect)(?:\/|$|#)/i;

/**
 * A path segment shaped like a token: 20+ URL-safe characters with letters and digits mixed. A
 * public record id (`evt_01JX…`, `ath_01JX…`: a lower-case prefix and `_`) is a name, not a token.
 */
const TOKEN_SEGMENT =
  /^(?![a-z]{2,8}_[0-9A-Za-z]+$)(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{20,}$/;

/**
 * Whether a short link's target carries a secret: a fragment, a credential-named query key, a page
 * whose address holds a credential, or a token-shaped path segment. A target that can't be parsed
 * counts as carrying one (fail closed).
 */
export function shortTargetCarriesSecret(target: string): boolean {
  let u: URL;
  try {
    u = new URL(target);
  } catch {
    return true;
  }
  if (u.hash.length > 1) return true;
  for (const key of u.searchParams.keys()) if (SECRET_QUERY_KEYS.test(key)) return true;
  if (SECRET_PATHS.test(u.pathname)) return true;
  return u.pathname.split("/").some((seg) => TOKEN_SEGMENT.test(seg));
}

/** The key of a secure short link's fragment (`#c=<code>`). */
export const SECURE_SHORT_FRAGMENT_KEY = "c";

/** The code of a secure short link's fragment (`#c=<code>`, or a bare `#<code>`), or "". */
export function secureCodeFromFragment(hash: string): string {
  const h = hash.replace(/^#/, "");
  const m = new RegExp(`(?:^|&)${SECURE_SHORT_FRAGMENT_KEY}=([^&]*)`).exec(h);
  const code = decodeURIComponent(m ? m[1]! : h);
  return code.length === SECURE_SHORT_CODE_LENGTH && isShortCode(code) ? code : "";
}
