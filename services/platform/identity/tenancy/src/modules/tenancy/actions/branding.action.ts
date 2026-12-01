import { planCapabilities } from "@academorix/api";
import { defineAcademyEmailPalette } from "@academorix/backend-kit/academy-email-palette";
import {
  ACADEMORIX_FONT_BASELINE,
  ACADEMORIX_VETTED_FONTS,
} from "@academorix/brand/theme-definitions";
import type { EmailPalette } from "@academorix/theming/email";
import { withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { Subscription } from "encore.dev/pubsub";
import { config, files, settings } from "~encore/clients";

import { guard } from "#lib/errors";
import type { TenantThemeInputWire } from "#lib/contracts/tenancy";
import { authAs } from "#lib/synthetic-auth";
import { settingsChanged } from "../../../../../../settings/src/infra/topics";
import {
  plainLine,
  sanitiseFromName,
  sanitiseHttpsUrl,
  sanitisePhone,
  sanitiseReplyTo,
  shortNameOf,
  socialLinksOf,
} from "../functions/branding-name.function";
import { brandingCache } from "../../../infra/cache";
import { TenantRow } from "../../../database/entities/entities";
import { tenantUpdated } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import { planOf } from "./plans.action";
import { verifiedReplyTo } from "../../reply_to/functions/reply-to-rules.function";
import { replyToRow } from "../../reply_to/services/reply-to-store.service";
import { themeWire } from "../../theme/actions/theme.action";
import { readStoredTheme } from "../../theme/services/theme-store.service";

export { sanitiseFromName, sanitiseReplyTo, shortNameOf };

// Spec 043, 4.3: the academy's email palette, read with Academorix's fonts.
const academyEmailPalette = defineAcademyEmailPalette({
  baseline: ACADEMORIX_FONT_BASELINE,
  fonts: ACADEMORIX_VETTED_FONTS,
});

/*
 * Spec 057 §4.2 (V.6): the one branding read every surface (email, push, PDF) takes. The plan
 * gate lives here only: an academy without `academyBranding` gets `source: "fallback"`
 * (Academorix frame) and no caller checks the plan itself. The academy name is always returned
 * because copy needs it; only the frame (logo, palette, theme, from-name) falls back.
 *
 * V.7: `branding.email.fromName` (sanitised again here) overrides the academy name as the From
 * display name; the operator's platform `branding.fallback` forces the Academorix frame for
 * every academy. Answers are cached in `tenancy-runtime` for 5 min, cleared per academy on
 * `tenant-updated` and on a `branding.*` settings change.
 *
 * `branding.email.replyTo` (sanitised again here) is the Reply-To on academy mail (row 2.36),
 * but only once the academy entered the code mailed to it (V.7, reply-to.ts): empty, unusable
 * or not verified yet = no Reply-To.
 */

export interface AcademyBranding {
  academy: { id: string; name: string; shortName: string | null };
  /** The academy logo for email (absolute URL), null = name only. */
  logoUrl: string | null;
  /** #16: the background `logoUrl` was made for (the light slot wins when both exist). */
  logoOn: "light" | "dark";
  /**
   * V.19: `logoUrl` is our own brand-assets copy of an uploaded logo (not an address the academy
   * typed), so a server may fetch it (the invoice PDF). Absent on answers cached before it.
   */
  logoHosted?: boolean;
  /**
   * #65 / #16: the logo made for dark backgrounds (absolute URL) when the academy uploaded one
   * besides `logoUrl`; the email band (always dark) shows it. Absent on answers cached before it.
   */
  logoDarkUrl?: string | null;
  /** #65: public contact details for the email footer (academy info: shown on every plan). */
  contact?: AcademyContact;
  /** Email band / keyline, contrast-checked; null = the Academorix night band and volt rule. */
  palette: EmailPalette | null;
  theme: TenantThemeInputWire | null;
  /** Display name before the From address (env-config email.from); null = plain "Academorix". */
  email: { fromName: string | null; replyTo: string | null };
  /** The academy's working language (en | ar), the fallback for its mail. */
  defaultLocale: string | null;
  /** V.18: the academy allows its short name on push for members of 2+ academies. */
  pushAcademyName: boolean;
  source: "academy" | "fallback";
}

export interface AcademyContact {
  address: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  socials: string[];
}

/** The `branding.*` settings values brandingFor applies (defaults when unreadable). */
export interface BrandingPrefs {
  /** `branding.email.fromName`; "" = the academy name. */
  fromName: string;
  /** `branding.email.replyTo`; "" = no Reply-To. */
  replyTo: string;
  /**
   * The address the academy proved by code (`reply_to_verifications`); null = none. `replyTo`
   * reaches mail only when it equals this.
   */
  replyToVerified: string | null;
  /** `branding.push.academyName`. */
  pushAcademyName: boolean;
  /** `branding.shortName`; "" = none (push uses the academy name). */
  shortName: string;
  /** Platform `branding.fallback`: the operator forced the Academorix frame. */
  forceFallback: boolean;
  /** #65: `branding.email.address` / `.phone` / `.contactEmail` / `.website` / `.socials`. */
  contact: AcademyContact;
}

export const NO_CONTACT: AcademyContact = {
  address: null,
  phone: null,
  email: null,
  website: null,
  socials: [],
};

export const DEFAULT_PREFS: BrandingPrefs = {
  fromName: "",
  replyTo: "",
  replyToVerified: null,
  pushAcademyName: true,
  forceFallback: false,
  shortName: "",
  contact: NO_CONTACT,
};

const BRANDING = "academyBranding";

/** Pure: the branding for an academy row, given its entitlement and `branding.*` settings. */
export function resolveBranding(
  t: {
    id: string;
    name: string;
    logoUrl: string | null;
    theme: unknown;
    defaultLocale: string | null;
    /** The dark-background logo's public address, when it differs from `logoUrl`. */
    logoDarkUrl?: string | null;
  },
  entitled: boolean,
  prefs: BrandingPrefs = DEFAULT_PREFS,
): AcademyBranding {
  const base = {
    academy: { id: t.id, name: t.name, shortName: shortNameOf(prefs.shortName) || null },
    defaultLocale: t.defaultLocale,
    pushAcademyName: prefs.pushAcademyName,
    contact: prefs.contact,
  };
  if (!entitled || prefs.forceFallback)
    return {
      ...base,
      logoUrl: null,
      logoOn: "light",
      logoHosted: false,
      logoDarkUrl: null,
      palette: null,
      theme: null,
      email: { fromName: null, replyTo: null },
      source: "fallback",
    };
  return {
    ...base,
    logoUrl: t.logoUrl,
    logoOn: logoSlotOf(t.theme),
    logoHosted: !!t.logoUrl && logoIsUpload(t.theme),
    logoDarkUrl: t.logoDarkUrl && t.logoDarkUrl !== t.logoUrl ? t.logoDarkUrl : null,
    palette: academyEmailPalette(t.theme),
    theme: themeWire(t.theme),
    email: {
      fromName: sanitiseFromName(prefs.fromName) ?? sanitiseFromName(t.name),
      replyTo: verifiedReplyTo(
        sanitiseReplyTo(prefs.replyTo),
        prefs.replyToVerified ? { address: prefs.replyToVerified, status: "verified" } : null,
      ),
    },
    source: "academy",
  };
}

/**
 * The slot the public `logoUrl` copy came from (theme.ts publishes the light logo, else the
 * dark one).
 */
export function logoSlotOf(theme: unknown): "light" | "dark" {
  const logo = (theme as { logo?: { light?: unknown; dark?: unknown } } | null)?.logo;
  return !logo?.light && logo?.dark ? "dark" : "light";
}

/** The published logo slot holds an upload (`fil_…`), served from our brand-assets bucket. */
export function logoIsUpload(theme: unknown): boolean {
  const logo = (theme as { logo?: { light?: unknown; dark?: unknown } } | null)?.logo;
  const v = logo?.light || logo?.dark;
  return typeof v === "string" && v.startsWith("fil_");
}

/** Pure: `branding.*` settings entries → prefs; a missing or mistyped value keeps its default. */
export function prefsFrom(entries: { key: string; value: unknown }[]): BrandingPrefs {
  const v = (key: string) => entries.find((e) => e.key === key)?.value;
  const fromName = v("branding.email.fromName");
  const replyTo = v("branding.email.replyTo");
  const push = v("branding.push.academyName");
  const fallback = v("branding.fallback");
  const short = v("branding.shortName");
  const str = (key: string) => {
    const x = v(key);
    return typeof x === "string" ? x : "";
  };
  return {
    contact: {
      address: plainLine(str("branding.email.address"), 200),
      phone: sanitisePhone(str("branding.email.phone")),
      email: sanitiseReplyTo(str("branding.email.contactEmail")),
      website: sanitiseHttpsUrl(str("branding.email.website")),
      socials: socialLinksOf(str("branding.email.socials")) ?? [],
    },
    shortName: typeof short === "string" ? short : DEFAULT_PREFS.shortName,
    fromName: typeof fromName === "string" ? fromName : DEFAULT_PREFS.fromName,
    replyTo: typeof replyTo === "string" ? replyTo : DEFAULT_PREFS.replyTo,
    // Not a setting: `prefsOf` fills it from the academy's verification row.
    replyToVerified: DEFAULT_PREFS.replyToVerified,
    pushAcademyName: typeof push === "boolean" ? push : DEFAULT_PREFS.pushAcademyName,
    forceFallback: typeof fallback === "boolean" ? fallback : DEFAULT_PREFS.forceFallback,
  };
}

async function isEntitled(tenantId: string): Promise<boolean> {
  const orm = await getOrm();
  const plan = await withTenant(orm, { tenantID: tenantId }, (em) => planOf(em));
  if (!planCapabilities(plan?.plan ?? null).includes(BRANDING)) return false;
  const authData = authAs({ tenantID: tenantId, name: "Branding" });
  return (await config.capabilityFlag({ key: BRANDING }, { authData })).on;
}

async function prefsOf(tenantId: string): Promise<BrandingPrefs> {
  const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "branding." });
  const prefs = prefsFrom(entries);
  if (!sanitiseReplyTo(prefs.replyTo)) return prefs;
  // An unreadable verification gives no Reply-To; the rest of the branding still applies.
  const row = await replyToRow(tenantId).catch(() => null);
  return { ...prefs, replyToVerified: row?.status === "verified" ? row.address : null };
}

async function compute(tenantId: string): Promise<AcademyBranding | null> {
  const orm = await getOrm();
  const t = await withGlobal(orm, (em) => em.findOne(TenantRow, { id: tenantId as never }));
  if (!t) return null;
  const theme = await readStoredTheme(t.id, t.theme);
  // A failed entitlement or settings read gives the Academorix frame / defaults; the send goes on.
  const [ok, prefs] = await Promise.all([
    isEntitled(t.id).catch(() => false),
    prefsOf(t.id).catch(() => DEFAULT_PREFS),
  ]);
  return resolveBranding(
    {
      id: t.id,
      name: t.name,
      logoUrl: t.logoUrl ?? null,
      logoDarkUrl: await darkLogoUrl(t.id, theme).catch(() => null),
      theme,
      defaultLocale: t.defaultLocale ?? null,
    },
    ok,
    prefs,
  );
}

/**
 * #65: the public address of the theme's dark-background logo when a light one is published too
 * (theme.ts publishes the light logo as `logoUrl`); null otherwise. An `https` logo as is, an
 * upload (`fil_…`) by its brand-assets address.
 */
async function darkLogoUrl(tenantId: string, theme: unknown): Promise<string | null> {
  const logo = (theme as { logo?: { light?: unknown; dark?: unknown } } | null)?.logo;
  const dark = logo?.dark;
  if (!logo?.light || typeof dark !== "string" || !dark) return null;
  if (dark.startsWith("https://")) return dark;
  if (!dark.startsWith("fil_")) return null;
  const authData = authAs({ tenantID: tenantId, name: "Branding" });
  const { files: info } = await files.fileInfo({ fileIds: [dark] }, { authData });
  return info[0]?.url ?? null;
}

/** `brandingFor(tenantId)` — internal; null for an unknown academy. */
export const brandingFor = api(
  { expose: false, method: "POST", path: "/internal/tenancy/branding" },
  async (req: { tenantId: string }): Promise<{ branding: AcademyBranding | null }> =>
    guard(async () => {
      const key = { tenant: req.tenantId };
      // The cache is best-effort: a miss or an unreachable cache reads through.
      const hit = await brandingCache.get(key).catch(() => undefined);
      if (hit) return { branding: JSON.parse(hit.branding) as AcademyBranding };
      const branding = await compute(req.tenantId);
      if (branding)
        await brandingCache.set(key, { branding: JSON.stringify(branding) }).catch(() => undefined);
      return { branding };
    }),
);

/** Drop the academy's cached `brandingFor` answer (theme, settings or Reply-To proof changed). */
export async function forgetBranding(tenantId: string) {
  await brandingCache.delete({ tenant: tenantId }).catch(() => undefined);
}

export const _brandingOnTenantUpdated = new Subscription(tenantUpdated, "branding-cache-tenant", {
  handler: async (msg) => forgetBranding(msg.tenantId),
});

// shortcut: a platform-scope `branding.fallback` change can't clear every academy's entry, so it
// applies within the 5 min TTL; add a cache-wide version key if incidents need it faster.
export const _brandingOnSettingsChanged = new Subscription(
  settingsChanged,
  "branding-cache-settings",
  {
    handler: async (msg) => {
      if (msg.tenantId && msg.key.startsWith("branding.")) await forgetBranding(msg.tenantId);
    },
  },
);
