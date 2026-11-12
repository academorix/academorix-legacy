import { emptySite, validateSite, type SiteDocument, type SiteLocale } from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import { files, tenancy } from "~encore/clients";

import type { TenantThemeInputWire } from "../../lib/contracts/tenancy";
import { can, requirePermission } from "../../lib/authz";
import { envConfig } from "../../lib/env-config";
import { coded, guard, withCode } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { hitIp } from "../../lib/rate-limit";
import { isFormerSiteHost } from "../../lib/site-hosts";
import { recordAudit } from "./audit-publish";
import { idempotencyStore, sendLimits } from "./cache";
import { getOrm } from "./orm";
import { inTenant, me, rootOf, type Caller } from "./shared";
import { purgeSiteCache } from "./site-purge";
import { tid } from "./tenant-sql";

/*
 * The academy website (ADR-0021, row 15.22) — content side. `apps/sites` renders it.
 *
 *   GET /marketing/site            the draft + what is live (`site.content.edit`)
 *   PUT /marketing/site            save the draft (validated; optimistic `version`; idempotent)
 *   PUT /marketing/site/publish    make the current draft live (idempotent; audited), then
 *                                  purge the academy's hosts from the apps/sites cache (site-purge.ts)
 *   GET /sites/resolve?host&path   PUBLIC: the live site for a host (apps/sites calls it)
 *
 * The document is schema-driven (`SiteDocument`): menus, pages of allow-listed sections and
 * SEO — never HTML. The public read resolves the host through tenancy (slug host or verified
 * website domain); the tenant comes from that lookup, never from the request.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

const editor = (): Caller => {
  const a = me();
  requirePermission(a, "site.content.edit", null);
  return a;
};

interface SiteRow {
  draft: SiteDocument;
  published: SiteDocument | null;
  version: number;
  updated_at: Date;
  published_at: Date | null;
}

export interface SiteEditorWire {
  draft: SiteDocument;
  /** What visitors see now; null = the site isn't live yet. */
  published: SiteDocument | null;
  /** True when the draft differs from what is live. */
  unpublishedChanges: boolean;
  /** 0 = never saved (the draft is the starter site). */
  version: number;
  updatedAt: string | null;
  publishedAt: string | null;
  canEdit: boolean;
}

const COLUMNS = `draft, published, version, updated_at, published_at`;

async function readRow(em: EntityManager): Promise<SiteRow | null> {
  const [r] = await em.execute<SiteRow[]>(
    `SELECT ${COLUMNS} FROM site_documents WHERE tenant_id = ?::uuid`,
    [tid(em)],
  );
  return r ?? null;
}

const same = (a: SiteDocument | null, b: SiteDocument | null) =>
  JSON.stringify(a) === JSON.stringify(b);

async function starter(a: Caller): Promise<SiteDocument> {
  const { academy } = await tenancy.academyProfile({ tenantId: a.tenantID });
  const locale = (["en", "ar", "ru"] as const).find((l) => l === academy?.defaultLocale) ?? "en";
  return emptySite(academy?.name ?? "", locale);
}

function editorView(r: SiteRow | null, fallback: SiteDocument, a: Caller): SiteEditorWire {
  const draft = r?.draft ?? fallback;
  const published = r?.published ?? null;
  return {
    draft,
    published,
    unpublishedChanges: !same(draft, published),
    version: r?.version ?? 0,
    updatedAt: r ? new Date(r.updated_at).toISOString() : null,
    publishedAt: r?.published_at ? new Date(r.published_at).toISOString() : null,
    canEdit: can(a, "site.content.edit", null),
  };
}

/** `GET /marketing/site` */
export const siteEditor = api(
  { expose: true, auth: true, method: "GET", path: "/marketing/site" },
  async (): Promise<SiteEditorWire> =>
    guard(async () => {
      const a = editor();
      const r = await inTenant(a, readRow);
      return editorView(r, r ? r.draft : await starter(a), a);
    }),
);

interface SaveSiteRequest extends Idem {
  /** The version the editor loaded (0 for a site never saved). */
  version: number;
  draft: SiteDocument;
}

/** `PUT /marketing/site` — replace the draft. Nothing changes for visitors until publish. */
export const saveSite = api(
  { expose: true, auth: true, method: "PUT", path: "/marketing/site" },
  async (req: SaveSiteRequest): Promise<SiteEditorWire> =>
    guard(async () => {
      const a = editor();
      const problems = validateSite(req.draft);
      if (problems.length)
        throw withCode(
          APIError.invalidArgument(problems[0]!).withDetails({ problems: problems.slice(0, 20) }),
          "marketing_site_invalid_input",
        );
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "saveSite", key: req.idempotencyKey },
        () =>
          inTenant(a, async (em) => {
            const t = tid(em);
            const user = fromPublicId("user", a.userID);
            // Optimistic: the row moves only from the version the editor loaded.
            const rows =
              req.version === 0
                ? await em.execute<SiteRow[]>(
                    `INSERT INTO site_documents (tenant_id, draft, version, updated_by, updated_at)
                     VALUES (?::uuid, ?::jsonb, 1, ?, now())
                     ON CONFLICT (tenant_id) DO NOTHING
                     RETURNING ${COLUMNS}`,
                    [t, JSON.stringify(req.draft), user],
                  )
                : await em.execute<SiteRow[]>(
                    `UPDATE site_documents SET draft = ?::jsonb, version = version + 1,
                       updated_by = ?, updated_at = now()
                     WHERE tenant_id = ?::uuid AND version = ?
                     RETURNING ${COLUMNS}`,
                    [JSON.stringify(req.draft), user, t, req.version],
                  );
            if (!rows[0])
              throw coded.aborted(
                "marketing_website_changed_reload_and_try_again",
                "The website changed — reload and try again",
              );
            await recordAudit(a, a.tenantID, {
              action: "site.draft_saved",
              scopePath: rootOf(a),
              target: { type: "site", id: "website", label: "Website" },
              idempotencyKey: req.idempotencyKey,
            });
            return editorView(rows[0], rows[0].draft, a);
          }),
      );
    }),
);

/** `PUT /marketing/site/publish` — the saved draft goes live (a repeat is a no-op). */
export const publishSite = api(
  { expose: true, auth: true, method: "PUT", path: "/marketing/site/publish" },
  async (req: Idem & { version: number }): Promise<SiteEditorWire> =>
    guard(async () => {
      const a = editor();
      const view = await idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "publishSite", key: req.idempotencyKey },
        () =>
          inTenant(a, async (em) => {
            const cur = await readRow(em);
            if (!cur)
              throw coded.failedPrecondition(
                "marketing_save_website_before_publishing_it",
                "Save the website before publishing it",
              );
            if (cur.version !== req.version)
              throw coded.aborted(
                "marketing_website_changed_reload_and_try_again",
                "The website changed — reload and try again",
              );
            // Re-checked: a draft saved before a rule tightened must not go live unchecked.
            const problems = validateSite(cur.draft);
            if (problems.length)
              throw coded.failedPrecondition("marketing_site_not_allowed_now", problems[0]!);
            if (same(cur.draft, cur.published)) return editorView(cur, cur.draft, a);
            const [r] = await em.execute<SiteRow[]>(
              `UPDATE site_documents SET published = draft, published_by = ?, published_at = now()
               WHERE tenant_id = ?::uuid AND version = ?
               RETURNING ${COLUMNS}`,
              [fromPublicId("user", a.userID), tid(em), req.version],
            );
            if (!r)
              throw coded.aborted(
                "marketing_website_changed_reload_and_try_again",
                "The website changed — reload and try again",
              );
            await recordAudit(a, a.tenantID, {
              action: "site.published",
              scopePath: rootOf(a),
              target: { type: "site", id: "website", label: "Website" },
              changes: [
                {
                  field: "version",
                  before: cur.published ? "live" : "not live",
                  after: String(r.version),
                  class: "public",
                },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            return editorView(r, r.draft, a);
          }),
      );
      // After the commit, and on a repeat too (it retries a purge that failed). Best effort.
      await purgeSiteCache(a.tenantID);
      return view;
    }),
);

// --- public ------------------------------------------------------------------------------------

export interface PublicSiteWire {
  academy: {
    slug: string;
    name: string;
    logoUrl: string | null;
    brandColor: string;
    defaultLocale: SiteLocale;
    /** ISO country of the academy (public: it picks `og:locale`, e.g. `en_AE`), or null. */
    country: string | null;
    theme: TenantThemeInputWire | null;
  };
  site: SiteDocument;
  /**
   * The one canonical host of this site (SEO audit C1): the academy's verified website custom
   * domain when it has one, else its slug host. `apps/sites` builds canonical, og:url, sitemap,
   * hreflang and JSON-LD ids from it, whichever host the visitor asked for.
   */
  primaryHost: string;
  /** When the live copy was published (ISO), for the sitemap's lastmod; null if unknown. */
  publishedAt: string | null;
  /**
   * True when the asked host is under an apex the sites have left (ADR-0021 §4): `apps/sites`
   * answers a permanent redirect to `primaryHost` instead of the page.
   */
  moved: boolean;
}

/** The request host as tenancy reads it: lowercase, no port, no trailing dot. */
const normalHost = (raw: string): string =>
  raw.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");

/** Per visitor IP (apps/sites forwards it) — the Worker caches, so this is generous. */
const RESOLVE_IP = { bucket: "site-resolve-ip", max: 600, windowMs: 600_000 };

/**
 * The favicon as a visitor's browser can load it. An uploaded favicon is a `fil_…` ref in the
 * theme, which only a member's signed URL opens; the public site gets its `brand-assets` copy
 * (files answers it only for a clean logo attached to this academy), else none. A typed `https`
 * favicon passes through as before. `tenantId` is the academy the host resolved to.
 */
export async function publicFavicon(
  tenantId: string,
  favicon: string | null | undefined,
): Promise<string | null> {
  if (!favicon) return null;
  if (!favicon.startsWith("fil_")) return favicon;
  return (await files.publicBrandAsset({ tenantId, fileId: favicon })).url;
}

/** The live site for a host, or null (unknown host, inactive academy, never published). */
export async function publicSite(host: string): Promise<PublicSiteWire | null> {
  const { academy } = await tenancy.academyProfile({ siteHost: host });
  if (!academy) return null;
  const live = await withTenant(await getOrm(), { tenantID: academy.id }, async (em) => {
    const [r] = await em.execute<
      { published: SiteDocument | null; published_at: Date | string | null }[]
    >(`SELECT published, published_at FROM site_documents WHERE tenant_id = ?::uuid`, [tid(em)]);
    return r?.published ? { doc: r.published, at: r.published_at } : null;
  });
  if (!live) return null;
  const published = live.doc;
  // The tenant is the one the host resolved to above, never client input.
  const { primary } = await tenancy.academySiteHosts({ tenantId: academy.id });
  const theme = academy.theme && {
    ...academy.theme,
    favicon: await publicFavicon(academy.id, academy.theme.favicon),
  };
  return {
    academy: {
      slug: academy.slug,
      name: academy.name,
      logoUrl: academy.logoUrl,
      brandColor: academy.brandColor,
      defaultLocale: published.defaultLocale,
      country: academy.country,
      theme,
    },
    site: published,
    // The asked host is one of the academy's hosts (it resolved), so it is a safe last resort.
    primaryHost: primary ?? normalHost(host),
    publishedAt: live.at ? new Date(live.at).toISOString() : null,
    moved: isFormerSiteHost(host, envConfig().sites.formerApexes),
  };
}

/**
 * `GET /sites/resolve?host=` — PUBLIC on purpose: the academy's published website, which is
 * public content. Answers `not_found` for anything that isn't a live academy site, without
 * saying why. Rate-limited per IP.
 */
export const resolveSite = api(
  { expose: true, auth: false, method: "GET", path: "/sites/resolve" },
  async (req: { host: Query<"host"> }): Promise<PublicSiteWire> =>
    guard(async () => {
      await hitIp(sendLimits, RESOLVE_IP);
      const host = (req.host ?? "").slice(0, 253);
      const site = host ? await publicSite(host) : null;
      if (!site) throw coded.notFound("marketing_site_not_found", "site not found");
      return site;
    }),
);
