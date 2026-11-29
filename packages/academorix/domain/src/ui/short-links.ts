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
