import type { SiteLocale } from "./site";
import type { SiteWordsPayload } from "./site-words";

/*
 * Who may see an academy's website (owner request via the CTO, 27 Nov 2026): Website → Visibility in
 * the console. Four modes, enforced by the API and the sites Worker, never by hiding things in a page:
 *
 *   coming_soon  a branded holding page (logo, name, sport, contact) with "Notify me when we open",
 *                which feeds the academy's leads through the website's verified question form.
 *                The default of a new academy: its `<slug>` host shows this page from sign-up.
 *   password     the real site behind one shared password (preview protection only, NOT a
 *                security boundary: a website never carries child data). The password is kept only
 *                as a hash; a right password gives the visitor a signed cookie for this site.
 *   live         the published site, as before this feature.
 *   maintenance  a short "We'll be back" page, with an optional end time.
 *
 * Every mode but live is out of search: noindex on the page, a robots.txt that disallows
 * everything, nothing in the sitemap or llms.txt. Members with the Website editor's preview grant
 * see the real site in any mode through the editor's preview.
 *
 * Until an academy chooses a mode, the mode follows its published state: coming soon while nothing
 * is published, live once it is (so every academy that was live before this feature stays live).
 * Choosing a mode is sticky: a later publish never changes it.
 */

/** Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types. */
export type SiteVisibilityMode = "coming_soon" | "password" | "live" | "maintenance";

/** The modes in the order the console offers them. */
export const SITE_VISIBILITY_MODES = [
  "coming_soon",
  "password",
  "live",
  "maintenance",
] as const satisfies readonly SiteVisibilityMode[];

/** Every mode that is not live: the public gets a holding page instead of the site. */
export type SiteHoldingMode = "coming_soon" | "password" | "maintenance";

export const isSiteVisibilityMode = (v: unknown): v is SiteVisibilityMode =>
  typeof v === "string" && (SITE_VISIBILITY_MODES as readonly string[]).includes(v);

/** The mode the public is served: the academy's choice, else derived from what is published. */
export function effectiveSiteVisibility(
  chosen: SiteVisibilityMode | null | undefined,
  published: boolean,
): SiteVisibilityMode {
  if (chosen && isSiteVisibilityMode(chosen)) return chosen;
  return published ? "live" : "coming_soon";
}

/**
 * Whether the published document is served to this visitor: live always, password only to a
 * visitor whose access cookie checked out, never in the two holding modes, never without a
 * published document (an explicit live with nothing published shows the coming soon page).
 */
export function siteServesDocument(
  mode: SiteVisibilityMode,
  published: boolean,
  unlocked: boolean,
): boolean {
  if (!published) return false;
  return mode === "live" || (mode === "password" && unlocked);
}

/**
 * The holding page a visitor gets instead, or null when the document is served. An explicit live
 * (or an unlocked password) with nothing published yet is the coming soon page.
 */
export function siteHoldingMode(
  mode: SiteVisibilityMode,
  published: boolean,
  unlocked: boolean,
): SiteHoldingMode | null {
  if (siteServesDocument(mode, published, unlocked)) return null;
  if (mode === "maintenance") return "maintenance";
  if (mode === "password" && published) return "password";
  return "coming_soon";
}

/** Only a live site may be listed anywhere: indexed, in robots.txt, the sitemap or llms.txt. */
export const siteListed = (mode: SiteVisibilityMode): boolean => mode === "live";

// --- the password ---------------------------------------------------------------------------------

export const SITE_PASSWORD_MIN = 8;
export const SITE_PASSWORD_MAX = 128;

/** How long a right password keeps a visitor in (the access cookie's life), in hours. */
export const SITE_ACCESS_HOURS = 168;

export type SitePasswordProblem = "password_short" | "password_long";

/** What is wrong with a new password, or null (pure; the server checks it again). */
export function sitePasswordProblem(password: string): SitePasswordProblem | null {
  const n = [...password].length;
  if (n < SITE_PASSWORD_MIN || password.trim().length === 0) return "password_short";
  if (n > SITE_PASSWORD_MAX) return "password_long";
  return null;
}

// --- maintenance ----------------------------------------------------------------------------------

/** The end of a maintenance window may be at most this far ahead. */
export const SITE_MAINTENANCE_MAX_DAYS = 30;

export type SiteMaintenanceProblem = "until_invalid" | "until_past" | "until_far";

/** What is wrong with a maintenance end time (an ISO instant), or null; null itself is fine. */
export function siteMaintenanceProblem(
  until: string | null | undefined,
  now = new Date(),
): SiteMaintenanceProblem | null {
  if (until === null || until === undefined || until === "") return null;
  const at = Date.parse(until);
  if (!Number.isFinite(at) || !/^\d{4}-\d{2}-\d{2}T/.test(until)) return "until_invalid";
  if (at <= now.getTime()) return "until_past";
  if (at > now.getTime() + SITE_MAINTENANCE_MAX_DAYS * 86_400_000) return "until_far";
  return null;
}

/** The end time a holding page still says ("Back by …"): none once it has passed. */
export const shownMaintenanceEnd = (
  until: string | null | undefined,
  now = new Date(),
): string | null => (until && Date.parse(until) > now.getTime() ? until : null);

// --- the holding page's contact --------------------------------------------------------------------

export const SITE_HOLDING_PHONE = /^\+?[0-9][0-9 ()-]{5,30}$/;
export const SITE_HOLDING_EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[A-Za-z]{2,24}$/;

export type SiteContactProblem = "phone_invalid" | "email_invalid";

/** What is wrong with the holding page's contact details (both optional), or null. */
export function siteContactProblem(
  phone: string | null | undefined,
  email: string | null | undefined,
): SiteContactProblem | null {
  if (phone && !SITE_HOLDING_PHONE.test(phone.trim())) return "phone_invalid";
  if (email && (email.length > 254 || !SITE_HOLDING_EMAIL.test(email.trim())))
    return "email_invalid";
  return null;
}

// --- wire -----------------------------------------------------------------------------------------

/** `GET /marketing/site/visibility`: the console's Visibility page. */
export interface SiteVisibilityWire {
  /** The mode visitors get now. */
  mode: SiteVisibilityMode;
  /** False until someone chooses: the mode then follows the published state. */
  chosen: boolean;
  /** A password is stored (as a hash); it is never sent back. */
  hasPassword: boolean;
  /** The maintenance end time (ISO), or null. */
  maintenanceUntil: string | null;
  /** The holding page's contact details. */
  contactPhone: string | null;
  contactEmail: string | null;
  /** The academy has a published site (live and password show it). */
  published: boolean;
  /** The site's address (its primary host), or null while the environment has no site hosts. */
  host: string | null;
  changedAt: string | null;
  /** The server's answer: this member may change it. */
  canEdit: boolean;
}

/** `PUT /marketing/site/visibility`. */
export interface SiteVisibilityInput {
  mode: SiteVisibilityMode;
  /** A new password (password mode). Omitted or null keeps the stored one; never sent back. */
  password?: string | null;
  /** Maintenance only: the end time (ISO) or null for none. */
  maintenanceUntil?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
}

/**
 * `GET /sites/holding?host=` (PUBLIC, for the sites Worker): what a holding page shows. Only the
 * academy's public branding, its sport keys and the contact details it typed for this page.
 */
export interface SiteHoldingWire {
  mode: SiteHoldingMode;
  academy: {
    slug: string;
    name: string;
    logoUrl: string | null;
    brandColor: string;
    defaultLocale: SiteLocale;
    country: string | null;
    theme: { primary: string | null; favicon?: string | null; radius?: string | null } | null;
  };
  /** The academy's sport keys (the registry's), shown by name. */
  sports: string[];
  contact: { phone: string | null; email: string | null };
  /** Maintenance: the end time still ahead (ISO), else null. */
  maintenanceUntil: string | null;
  /** The academy's time zone (the end time is shown in it). */
  timeZone: string;
  /** Coming soon: the "Notify me" form is open (the website's question form). */
  notify: boolean;
  primaryHost: string;
  /** The asked host is under an apex the sites have left: redirect to `primaryHost`. */
  moved: boolean;
  /** The site's words (the platform catalogue with the academy's own). */
  words: SiteWordsPayload;
}

/** `POST /sites/access`: a password for a password-mode site. */
export type SiteAccessOutcome = "ok" | "wrong" | "rate_limited" | "not_protected";

export interface SiteAccessResult {
  outcome: SiteAccessOutcome;
  /** The signed access value for the cookie, only with `ok`. */
  token: string | null;
  /** The cookie's life in seconds, only with `ok`. */
  maxAgeSeconds: number | null;
}
