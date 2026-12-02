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
  type SiteAccessResult,
  type SiteHoldingWire,
  type SiteLocale,
  type SiteVisibilityInput,
  type SiteVisibilityMode,
  type SiteVisibilityWire,
} from "@academorix/domain";
import { fromPublicId } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";
import { config, tenancy } from "~encore/clients";

import { requirePermission } from "#lib/authz";
import { envConfig } from "#lib/env-config";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import {
  clientIp,
  hitIp,
  limitNetworkOf,
  skipIp,
  takeAttempt,
  takeNetworkAttempt,
} from "#lib/rate-limit";
import { isFormerSiteHost } from "#lib/site-hosts";
import { recordAudit } from "../../marketing/functions/audit-publish.function";
import { idempotencyStore, sendLimits } from "../../../infra/cache";
import { inTenant, me, rootOf, type Caller } from "../../campaigns/services/shared.service";
import { publicFavicon } from "../functions/site-favicon.function";
import { siteExtrasFor } from "./site-words.action";
import { purgeSiteCache } from "../services/site-purge.service";
import {
  hasPublished,
  readVisibility,
  siteGateFor,
  type VisibilityRow,
} from "../services/site-visibility-gate.service";
import {
  SITE_ACCESS_IP,
  SITE_ACCESS_IP_SITE,
  SITE_ACCESS_SITE,
  accessLimitKey,
  newAccessKey,
  signSiteAccess,
  visibilityAuditChanges,
} from "../functions/site-visibility-rule.function";
import { tid } from "../../campaigns/services/tenant-sql.service";

export {
  gateAudience,
  gateOpen,
  siteAudienceFor,
  siteGateFor,
  siteOpenTo,
  type SiteAudience,
  type SiteGate,
} from "../services/site-visibility-gate.service";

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
 * The site itself is served only through `siteOpenTo` (site-visibility-gate.ts: resolve, live data,
 * news, forms, pictures, downloads, words, the website bar): the mode is enforced here, on the API, whatever a page
 * or a Worker does. The password is kept only as a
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
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/marketing/site/visibility" },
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
              // The proposed row is checked against `site_visibility_password_check` BEFORE the
              // conflict is resolved, so a password-mode row with no new password must already
              // carry the stored hash and access key (the same ones the update keeps): the check
              // stays as it is, and switching back needs no new password.
              `INSERT INTO site_visibility AS v (tenant_id, mode, password_hash, access_key,
                 maintenance_until, contact_phone, contact_email, changed_by, changed_at)
               VALUES (?::uuid, ?,
                 COALESCE(?::text, (SELECT s.password_hash FROM site_visibility s WHERE s.tenant_id = ?::uuid)),
                 COALESCE(?::text, (SELECT s.access_key FROM site_visibility s WHERE s.tenant_id = ?::uuid)),
                 ?::timestamptz, ?, ?, ?::uuid, now())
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
                tid(em),
                key,
                tid(em),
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
  { expose: true, sensitive: true, auth: false, method: "GET", path: "/sites/holding" },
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
 * address comes from the edge (`clientIp`, trusted only with our Worker's proof). Three limits,
 * every one FAILING CLOSED (a cache that can't count refuses) and every one counted per visitor
 * NETWORK (`limitNetworkOf`: an IPv6 client is its /64, so rotating addresses inside it buys no
 * fresh allowance): every try across all sites (`SITE_ACCESS_IP`, `takeNetworkAttempt`, before the
 * host is even looked up, never refunded); and wrong passwords per network AND site and per site,
 * each taken as ONE atomic increment before any hash is checked (`takeAttempt`: concurrent guesses
 * can't all read the same count), refunded when the password is right so only misses stay counted. Once spent, the answer is `rate_limited` before any hash is
 * checked. A right password answers the signed access value and its life; nothing about the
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
      // Address-less calls (`encore test`) skip the address counts; the rules are tested with
      // explicit addresses (site-visibility.test.ts, rate-limit.test.ts).
      const ip = clientIp();
      const known = !skipIp(ip);
      if (known) {
        const anyTry = await takeNetworkAttempt(sendLimits, SITE_ACCESS_IP, ip);
        if (!anyTry.allowed) return none("rate_limited");
      }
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
      const network = known ? limitNetworkOf(ip) : "unknown";
      const perNetwork = await takeAttempt(
        sendLimits,
        SITE_ACCESS_IP_SITE,
        accessLimitKey(academy.id, network),
      );
      if (!perNetwork.allowed) return none("rate_limited");
      const perSite = await takeAttempt(sendLimits, SITE_ACCESS_SITE, academy.id);
      if (!perSite.allowed) {
        // Never checked: this try is no miss on the network's count either.
        await perNetwork.refund();
        return none("rate_limited");
      }
      const password = typeof req.password === "string" ? req.password : "";
      const ok =
        password.length > 0 &&
        [...password].length <= SITE_PASSWORD_MAX &&
        (await verifyPassword(password, hash));
      // A wrong password stays counted on both; a right one is no miss.
      if (!ok) return none("wrong");
      await Promise.all([perNetwork.refund(), perSite.refund()]);
      const signed = signSiteAccess(key, academy.id);
      return { outcome: "ok", token: signed.token, maxAgeSeconds: signed.maxAgeSeconds };
    }),
);
