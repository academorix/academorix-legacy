import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { SITE_ACCESS_HOURS, type SiteVisibilityMode } from "@academorix/domain";

import type { AuditFieldChangeV1 } from "../../../../../../platform/audit/src/infra/topics";
import type { RateLimitRule } from "../../../../../../lib/rate-limit";

/*
 * The pure half of website visibility (site-visibility.ts holds the store and the endpoints): the
 * visitor's access cookie for a password-mode site, the password limits and the audit lines.
 * No Encore import, so the unit tests run without the runtime.
 *
 * The access value is `<expiry, unix seconds>.<HMAC-SHA256, base64url>` over
 * `site-access|v1|<tenant>|<expiry>`, keyed by the academy's own random `access_key` (stored beside
 * the password hash, renewed with every new password). It names no visitor and holds nothing
 * secret: it only proves that this browser gave this site's current password before the expiry. It
 * is checked by the API on every read that serves the site; the sites Worker only carries it.
 */

/** A new access key: 32 random bytes, base64url. */
export const newAccessKey = (): string => randomBytes(32).toString("base64url");

/** What an access value looks like (the Worker and the API refuse anything else unread). */
export const SITE_ACCESS_VALUE = /^\d{10}\.[A-Za-z0-9_-]{43}$/;

const sign = (key: string, tenantId: string, exp: number): string =>
  createHmac("sha256", key).update(`site-access|v1|${tenantId}|${exp}`).digest("base64url");

/** The access value for a visitor who gave the right password now, and its life in seconds. */
export function signSiteAccess(
  key: string,
  tenantId: string,
  now = Date.now(),
  hours = SITE_ACCESS_HOURS,
): { token: string; maxAgeSeconds: number } {
  const maxAgeSeconds = hours * 3600;
  const exp = Math.floor(now / 1000) + maxAgeSeconds;
  return { token: `${exp}.${sign(key, tenantId, exp)}`, maxAgeSeconds };
}

/**
 * True when `token` was signed with `key` for `tenantId` and has not expired (and does not claim a
 * life longer than any this server gives). Constant time over the signature; anything malformed is
 * false.
 */
export function siteAccessValid(
  key: string | null | undefined,
  tenantId: string,
  token: string | null | undefined,
  now = Date.now(),
  hours = SITE_ACCESS_HOURS,
): boolean {
  if (!key || !token || !SITE_ACCESS_VALUE.test(token)) return false;
  const [expRaw, sig] = token.split(".");
  const exp = Number(expRaw);
  const nowS = Math.floor(now / 1000);
  if (!Number.isSafeInteger(exp) || exp <= nowS || exp > nowS + hours * 3600 + 60) return false;
  const want = Buffer.from(sign(key, tenantId, exp));
  const got = Buffer.from(sig ?? "");
  return want.length === got.length && timingSafeEqual(want, got);
}

// --- the password's limits --------------------------------------------------------------------------

/**
 * Every password try per visitor network, right or wrong, across every site: thirty in 15 minutes.
 * Counted before the host is looked up, so one visitor can't sweep many academies' forms with ten
 * guesses each. Counted under `limitNetworkOf` (an IPv6 client is its /64: rotating addresses inside
 * it shares one allowance), one atomic increment per try, and fails closed (`takeNetworkAttempt`).
 */
export const SITE_ACCESS_IP: RateLimitRule = {
  bucket: "site-access-ip",
  max: 30,
  windowMs: 15 * 60_000,
};

/**
 * Wrong passwords per visitor network AND site: ten in 15 minutes, then that network waits for the
 * window to end on that site. Each try is one atomic increment taken before the hash is checked
 * (`takeAttempt`, so concurrent guesses can't share one read of the count) and refunded when the
 * password is right: only misses stay counted, so a family who types it right is never slowed.
 * Fails closed.
 */
export const SITE_ACCESS_IP_SITE: RateLimitRule = {
  bucket: "site-access-ip-site",
  max: 10,
  windowMs: 15 * 60_000,
};

/** Wrong passwords per site from every network together (a spread-out guesser); as above. */
export const SITE_ACCESS_SITE: RateLimitRule = {
  bucket: "site-access-site",
  max: 200,
  windowMs: 15 * 60_000,
};

/** The counter value of the per-network rule: the site first, so the egress rule can read it. */
export const accessLimitKey = (tenantId: string, network: string): string =>
  `${tenantId}:${network}`;

// --- the coming soon page's notify form ----------------------------------------------------------

/**
 * The programmes a form's config offers (pure). The coming soon page's notify form (`notifyOnly`)
 * offers none, whatever the academy chose to make bookable: it is a question form on a site that
 * shows nothing yet, so nothing of the academy's list (not even as public keys) leaves the API.
 */
export function formConfigProgrammes<T>(
  notifyOnly: boolean,
  bookable: string,
  chosen: readonly string[],
  publicKeyOf: (ref: string) => T,
): T[] | null {
  if (notifyOnly || bookable !== "chosen") return null;
  return chosen.map(publicKeyOf);
}

// --- audit -----------------------------------------------------------------------------------------

export interface VisibilityAuditInput {
  before: { mode: SiteVisibilityMode; chosen: boolean; hasPassword: boolean };
  after: { mode: SiteVisibilityMode; maintenanceEnd: boolean };
  /** A new password was saved (its value is never audited). */
  passwordChanged: boolean;
  contactChanged: boolean;
}

/**
 * The audit lines of a visibility change: enums only (the modes, "set" / "changed" / "none"),
 * never the password, the contact details or the end time.
 */
export function visibilityAuditChanges(i: VisibilityAuditInput): AuditFieldChangeV1[] {
  const out: AuditFieldChangeV1[] = [
    {
      field: "mode",
      before: i.before.chosen ? i.before.mode : `${i.before.mode} (default)`,
      after: i.after.mode,
      class: "public",
    },
  ];
  if (i.passwordChanged)
    out.push({
      field: "password",
      before: i.before.hasPassword ? "set" : "none",
      after: "changed",
      class: "public",
    });
  if (i.after.mode === "maintenance")
    out.push({
      field: "maintenanceEnd",
      after: i.after.maintenanceEnd ? "set" : "none",
      class: "public",
    });
  if (i.contactChanged) out.push({ field: "holdingContact", after: "changed", class: "public" });
  return out;
}
