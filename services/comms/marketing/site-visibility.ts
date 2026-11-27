import { hashPassword, verifyPassword } from "@academorix/backend-kit/password-hash";
import {
  SITE_PASSWORD_MAX,
  effectiveSiteVisibility,
  isSiteVisibilityMode,
  shownMaintenanceEnd,
  siteContactProblem,
  siteHoldingMode,
  siteMaintenanceProblem,
  sitePasswordProblem,
  siteServesDocument,
  type SiteAccessResult,
  type SiteHoldingWire,
  type SiteLocale,
  type SiteVisibilityInput,
  type SiteVisibilityMode,
  type SiteVisibilityWire,
} from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";
import { config, tenancy } from "~encore/clients";

import { requirePermission } from "../../lib/authz";
import { envConfig } from "../../lib/env-config";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { clientIp, countMiss, hitIp, limitNetworkOf, skipIp, spent } from "../../lib/rate-limit";
import { isFormerSiteHost } from "../../lib/site-hosts";
import { recordAudit } from "./audit-publish";
import { idempotencyStore, sendLimits } from "./cache";
import { getOrm } from "./orm";
import { inTenant, me, rootOf, type Caller } from "./shared";
import { publicFavicon } from "./site-favicon";
import { siteExtrasFor } from "./site-words";
import { purgeSiteCache } from "./site-purge";
import {
  SITE_ACCESS_IP_SITE,
  SITE_ACCESS_SITE,
  accessLimitKey,
  newAccessKey,
  signSiteAccess,
  siteAccessValid,
  visibilityAuditChanges,
} from "./site-visibility-rule";
import { tid } from "./tenant-sql";

/*
 * Who may see the academy's website (Website → Visibility; domain site-visibility.ts has the modes
 * and their rules, site-visibility-rule.ts the access value and the limits):
 *
 *   GET  /marketing/site/visibility   the mode, whether a password is set (never the password),
 *                                     the maintenance end and the holding page's contact
 *   PUT  /marketing/site/visibility   change it (`site.content.edit` behind `sites.builder`;
 *                                     audited with enums only; the academy's hosts are purged)
 *   GET  /sites/holding?host=         PUBLIC, for the sites Worker: the holding page of a site that
 *                                     is not live (`not_found` for a live site or an unknown host)
 *   POST /sites/access                PUBLIC, for the sites Worker: a password for a password-mode
 *                                     site, limited per visitor network and site; a right one
 *                                     answers the signed access value the Worker keeps in a cookie
 *
 * The site itself is served only through `siteOpenTo` (resolve, live data, news, forms): the mode is
 * enforced here, on the API, whatever a page or a Worker does. The password is kept only as a
 * scrypt hash; the PUT and POST that carry it are `sensitive` (no payload in traces) and nothing
 * here logs one. A password-mode site is preview protection, not a security boundary: a website
 * never carries child data.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

/** Both gates of the console page: the permission and the Website editor's flag. */
async function visibilityEditor(): Promise<Caller> {
  const a = me();
  requirePermission(a, "site.content.edit", null);
  if (!(await config.capabilityFlag({ key: "sites.builder" })).on)
    throw coded.failedPrecondition(
      "marketing_website_editor_is_not_available",
      "The Website editor isn't available for this academy",
    );
  return a;
}

// --- the store ---------------------------------------------------------------------------------

interface VisibilityRow {
  mode: SiteVisibilityMode;
  password_hash: string | null;
  access_key: string | null;
  maintenance_until: Date | null;
  contact_phone: string | null;
  contact_email: string | null;
  changed_at: Date;
}

/** The academy's chosen visibility (inside its tenant), or null when it never chose. */
async function readVisibility(em: EntityManager): Promise<VisibilityRow | null> {
  const [r] = await em.execute<VisibilityRow[]>(
    `SELECT mode, password_hash, access_key, maintenance_until, contact_phone, contact_email,
            changed_at
       FROM site_visibility WHERE tenant_id = ?::uuid`,
    [tid(em)],
  );
  return r && isSiteVisibilityMode(r.mode) ? r : null;
}

async function hasPublished(em: EntityManager): Promise<boolean> {
  const [r] = await em.execute<{ published: boolean }[]>(
    `SELECT published IS NOT NULL AS published FROM site_documents WHERE tenant_id = ?::uuid`,
    [tid(em)],
  );
  return r?.published === true;
}

/** One academy's visibility as the public side reads it (tenant from the host lookup). */
export interface SiteGate {
  mode: SiteVisibilityMode;
  published: boolean;
  row: VisibilityRow | null;
}

export async function siteGateFor(tenantId: string): Promise<SiteGate> {
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const [row, published] = [await readVisibility(em), await hasPublished(em)];
    return { mode: effectiveSiteVisibility(row?.mode, published), published, row };
  });
}

/** True when the gate lets this visitor (with `access`, the value of their cookie) see the site. */
export function gateOpen(gate: SiteGate, tenantId: string, access: string | undefined): boolean {
  const unlocked =
    gate.mode === "password" && siteAccessValid(gate.row?.access_key, tenantId, access);
  return siteServesDocument(gate.mode, gate.published, unlocked);
}

/**
 * Whether the academy's published site may be served to this visitor: live, or password with a
 * valid access value. Every public read of the site's content asks this first.
 */
export async function siteOpenTo(tenantId: string, access?: string): Promise<boolean> {
  return gateOpen(await siteGateFor(tenantId), tenantId, access);
}

// --- the console -------------------------------------------------------------------------------

async function primaryHostOf(tenantId: string): Promise<string | null> {
  const { primary } = await tenancy
    .academySiteHosts({ tenantId })
    .catch(() => ({ primary: null as string | null }));
  return primary;
}

function wireOf(
  row: VisibilityRow | null,
  published: boolean,
  host: string | null,
): SiteVisibilityWire {
  return {
    mode: effectiveSiteVisibility(row?.mode, published),
    chosen: row !== null,
    hasPassword: !!row?.password_hash,
    maintenanceUntil: row?.maintenance_until ? new Date(row.maintenance_until).toISOString() : null,
    contactPhone: row?.contact_phone ?? null,
    contactEmail: row?.contact_email ?? null,
    published,
    host,
    changedAt: row ? new Date(row.changed_at).toISOString() : null,
    canEdit: true,
  };
}

/** `GET /marketing/site/visibility` */
export const siteVisibility = api(
  { expose: true, auth: true, method: "GET", path: "/marketing/site/visibility" },
  async (): Promise<SiteVisibilityWire> =>
    guard(async () => {
      const a = await visibilityEditor();
      const { row, published } = await inTenant(a, async (em) => ({
        row: await readVisibility(em),
        published: await hasPublished(em),
      }));
      return wireOf(row, published, await primaryHostOf(a.tenantID));
    }),
);

const trimmed = (v: string | null | undefined): string | null => {
  const t = typeof v === "string" ? v.trim() : "";
  return t ? t : null;
};

/** The input checked: a coded refusal for the first problem (pure on its inputs). */
function checked(
  req: SiteVisibilityInput,
  storedHash: boolean,
  now: Date,
): {
  mode: SiteVisibilityMode;
  password: string | null;
  until: string | null;
  phone: string | null;
  email: string | null;
} {
  if (!isSiteVisibilityMode(req.mode))
    throw coded.invalidArgument("marketing_site_visibility_invalid", "Choose who sees the website");
  const password = typeof req.password === "string" && req.password !== "" ? req.password : null;
  if (password !== null) {
    const problem = sitePasswordProblem(password);
    if (problem === "password_short")
      throw coded.invalidArgument(
        "marketing_site_password_short",
        "The password needs at least 8 characters",
      );
    if (problem === "password_long")
      throw coded.invalidArgument(
        "marketing_site_password_long",
        "The password can have at most 128 characters",
      );
  }
  if (req.mode === "password" && !password && !storedHash)
    throw coded.invalidArgument(
      "marketing_site_password_required",
      "Set a password to protect the website with",
    );
  const until = req.mode === "maintenance" ? trimmed(req.maintenanceUntil) : null;
  const late = siteMaintenanceProblem(until, now);
  if (late === "until_invalid")
    throw coded.invalidArgument(
      "marketing_site_maintenance_end_invalid",
      "The end time isn't a time we can read",
    );
  if (late === "until_past")
    throw coded.invalidArgument(
      "marketing_site_maintenance_end_past",
      "The end time has already passed",
    );
  if (late === "until_far")
    throw coded.invalidArgument(
      "marketing_site_maintenance_end_far",
      "The end time can be at most 30 days away",
    );
  const phone = trimmed(req.contactPhone);
  const email = trimmed(req.contactEmail);
  if (siteContactProblem(phone, email))
    throw coded.invalidArgument(
      "marketing_site_holding_contact_invalid",
      "Check the phone number and the email address",
    );
  return {
    mode: req.mode,
    password,
    until: until ? new Date(until).toISOString() : null,
    phone,
    email,
  };
}

/**
 * `PUT /marketing/site/visibility` — choose who sees the website. A new password is hashed before
 * the transaction (scrypt) and gets a new access key, so every earlier visitor cookie ends. Audited
 * as `site.visibility_changed` with enums only; the academy's hosts are purged after the commit.
 */
export const saveSiteVisibility = api(
  {
    expose: true,
    auth: true,
    sensitive: true,
    method: "PUT",
    path: "/marketing/site/visibility",
  },
  async (req: Idem & SiteVisibilityInput): Promise<SiteVisibilityWire> =>
    guard(async () => {
      const a = await visibilityEditor();
      const out = await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveSiteVisibility",
          key: req.idempotencyKey,
        },
        async () => {
          const before = await inTenant(a, async (em) => ({
            row: await readVisibility(em),
            published: await hasPublished(em),
          }));
          const input = checked(req, !!before.row?.password_hash, new Date());
          // Hashed outside the transaction (scrypt takes tens of milliseconds); never stored plain.
          const hash = input.password ? await hashPassword(input.password) : null;
          const key = hash ? newAccessKey() : null;
          return inTenant(a, async (em) => {
            const [row] = await em.execute<VisibilityRow[]>(
              `INSERT INTO site_visibility AS v (tenant_id, mode, password_hash, access_key,
                 maintenance_until, contact_phone, contact_email, changed_by, changed_at)
               VALUES (?::uuid, ?, ?, ?, ?::timestamptz, ?, ?, ?::uuid, now())
               ON CONFLICT (tenant_id) DO UPDATE SET
                 mode = EXCLUDED.mode,
                 password_hash = COALESCE(EXCLUDED.password_hash, v.password_hash),
                 access_key = COALESCE(EXCLUDED.access_key, v.access_key),
                 maintenance_until = EXCLUDED.maintenance_until,
                 contact_phone = EXCLUDED.contact_phone,
                 contact_email = EXCLUDED.contact_email,
                 changed_by = EXCLUDED.changed_by,
                 changed_at = EXCLUDED.changed_at
               RETURNING mode, password_hash, access_key, maintenance_until, contact_phone,
                         contact_email, changed_at`,
              [
                tid(em),
                input.mode,
                hash,
                key,
                input.until,
                input.phone,
                input.email,
                fromPublicId("user", a.userID),
              ],
            );
            const published = await hasPublished(em);
            await recordAudit(a, a.tenantID, {
              action: "site.visibility_changed",
              scopePath: rootOf(a),
              target: { type: "site", id: "website", label: "Website" },
              changes: visibilityAuditChanges({
                before: {
                  mode: effectiveSiteVisibility(before.row?.mode, before.published),
                  chosen: before.row !== null,
                  hasPassword: !!before.row?.password_hash,
                },
                after: { mode: input.mode, maintenanceEnd: input.until !== null },
                passwordChanged: hash !== null,
                contactChanged:
                  (before.row?.contact_phone ?? null) !== input.phone ||
                  (before.row?.contact_email ?? null) !== input.email,
              }),
              idempotencyKey: req.idempotencyKey,
            });
            return wireOf(row ?? null, published, null);
          });
        },
      );
      // After the commit (and on a repeat, which retries a purge that failed). Best effort.
      await purgeSiteCache(a.tenantID);
      return { ...out, host: await primaryHostOf(a.tenantID) };
    }),
);

// --- the public side ---------------------------------------------------------------------------

/** Per visitor IP: the Worker caches the answer per host, so this is generous. */
const HOLDING_IP = { bucket: "site-holding-ip", max: 600, windowMs: 600_000 };

const normalHost = (raw: string): string =>
  raw.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");

const LOCALES: readonly SiteLocale[] = ["en", "ar", "ru"];

/**
 * `GET /sites/holding?host=` — PUBLIC on purpose: the holding page of an academy site that is not
 * live (coming soon, password, maintenance). Only the academy's public branding, its sport keys and
 * the contact details typed for this page. `not_found` (the same for every miss) for an unknown
 * host and for a live site, which `/sites/resolve` serves.
 */
export const siteHolding = api(
  { expose: true, auth: false, method: "GET", path: "/sites/holding" },
  async (req: { host: Query<"host"> }): Promise<SiteHoldingWire> =>
    guard(async () => {
      await hitIp(sendLimits, HOLDING_IP);
      const host = normalHost((req.host ?? "").slice(0, 253));
      const { academy } = host
        ? await tenancy.academyProfile({ siteHost: host })
        : { academy: null };
      if (!academy) throw coded.notFound("marketing_site_not_found", "site not found");
      const gate = await siteGateFor(academy.id);
      const mode = siteHoldingMode(gate.mode, gate.published, false);
      if (!mode) throw coded.notFound("marketing_site_not_found", "site not found");
      const [{ academy: profile }, primary, extras] = await Promise.all([
        tenancy.academyProfile({ tenantId: academy.id }),
        primaryHostOf(academy.id),
        siteExtrasFor(academy.id, null),
      ]);
      const theme = academy.theme && {
        primary: academy.theme.primary ?? null,
        favicon: await publicFavicon(academy.id, academy.theme.favicon),
        radius: academy.theme.radius ?? null,
      };
      return {
        mode,
        academy: {
          slug: academy.slug,
          name: academy.name,
          logoUrl: academy.logoUrl,
          brandColor: academy.brandColor,
          defaultLocale: LOCALES.find((l) => l === academy.defaultLocale) ?? "en",
          country: academy.country,
          theme,
        },
        sports: academy.sports ?? [],
        contact: { phone: gate.row?.contact_phone ?? null, email: gate.row?.contact_email ?? null },
        maintenanceUntil:
          mode === "maintenance"
            ? shownMaintenanceEnd(
                gate.row?.maintenance_until
                  ? new Date(gate.row.maintenance_until).toISOString()
                  : null,
              )
            : null,
        timeZone: profile?.timezone ?? "UTC",
        notify: mode === "coming_soon",
        primaryHost: primary ?? host,
        moved: isFormerSiteHost(host, envConfig().sites.formerApexes),
        words: extras.words,
      };
    }),
);

/**
 * `POST /sites/access` — PUBLIC on purpose, for the sites Worker's password form. The visitor's
 * network comes from the edge (`clientIp`, trusted only with our Worker's proof). Wrong passwords
 * are counted per network AND site and per site; once spent, the answer is `rate_limited` before any
 * hash is checked. A right password answers the signed access value and its life; nothing about the
 * password is kept, logged or traced (`sensitive`).
 */
export const siteAccess = api(
  { expose: true, auth: false, sensitive: true, method: "POST", path: "/sites/access" },
  async (req: { host: string; password: string }): Promise<SiteAccessResult> =>
    guard(async () => {
      const none = (outcome: SiteAccessResult["outcome"]): SiteAccessResult => ({
        outcome,
        token: null,
        maxAgeSeconds: null,
      });
      const host = normalHost((req.host ?? "").slice(0, 253));
      const { academy } = host
        ? await tenancy.academyProfile({ siteHost: host })
        : { academy: null };
      if (!academy) return none("not_protected");
      const gate = await siteGateFor(academy.id);
      const hash = gate.row?.password_hash;
      const key = gate.row?.access_key;
      if (gate.mode !== "password" || !gate.published || !hash || !key)
        return none("not_protected");
      const ip = clientIp();
      const network = skipIp(ip) ? "unknown" : limitNetworkOf(ip);
      const perNetwork = accessLimitKey(academy.id, network);
      if (
        (await spent(sendLimits, SITE_ACCESS_IP_SITE, perNetwork)) ||
        (await spent(sendLimits, SITE_ACCESS_SITE, academy.id))
      )
        return none("rate_limited");
      const password = typeof req.password === "string" ? req.password : "";
      const ok =
        password.length > 0 &&
        [...password].length <= SITE_PASSWORD_MAX &&
        (await verifyPassword(password, hash));
      if (!ok) {
        await countMiss(sendLimits, SITE_ACCESS_IP_SITE, perNetwork);
        await countMiss(sendLimits, SITE_ACCESS_SITE, academy.id);
        return none("wrong");
      }
      const signed = signSiteAccess(key, academy.id);
      return { outcome: "ok", token: signed.token, maxAgeSeconds: signed.maxAgeSeconds };
    }),
);
