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
