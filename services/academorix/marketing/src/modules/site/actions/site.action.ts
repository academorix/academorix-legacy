import {
  emptySite,
  isSiteV2,
  sitePromotedApp,
  upgradeSite,
  validateSite,
  type OrgHubDocument,
  type PublicPolicies,
  type PublicSiteDocument,
  type SiteAcademyMark,
  type SiteDocument,
  type SiteDocumentV2,
  type SiteImageLookup,
  type SiteLocale,
  type SitePublicExtras,
  type SiteTerms,
  type SiteWordsPayload,
} from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { config, files, tenancy } from "~encore/clients";

import type { TenantThemeInputWire } from "#lib/contracts/tenancy";
import { can, requirePermission } from "#lib/authz";
import { envConfig } from "#lib/env-config";
import { coded, guard, withCode } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { hitIp } from "#lib/rate-limit";
import { isFormerSiteHost } from "#lib/site-hosts";
import { recordAudit } from "../../marketing/functions/audit-publish.function";
import { idempotencyStore, sendLimits } from "../../../infra/cache";
import { getOrm } from "../../../database/orm";
import { inTenant, me, rootOf, type Caller } from "../../campaigns/services/shared.service";
import { dropWithdrawnQuotes } from "./site-asks.action";
import { brandedAppOf } from "./site-app.action";
import { academyMarkOf } from "../services/site-marks.service";
import { liveOfferKeys } from "./site-offers.action";
import { publicKey } from "./site-v2.action";
import { siteDownloadLookup } from "./site-downloads.action";
import { gonePostsOf } from "./site-post-checks.action";
import { publicHub } from "./site-hub.action";
import { siteExtrasFor } from "./site-words.action";
import { liveDocument, type LiveRow } from "../functions/site-live-document.function";
import { siteImageLookup } from "./site-images.action";
import { publicFavicon } from "../functions/site-favicon.function";
import { purgeSiteCache } from "../services/site-purge.service";
import { siteOpenTo } from "./site-visibility.action";
import { tid } from "../../campaigns/services/tenant-sql.service";

/*
 * The academy website (ADR-0021, row 15.22) — content side. `apps/sites/sites` renders it.
 *
 *   GET /marketing/site            the draft + what is live (`site.content.edit`)
 *   PUT /marketing/site            save the draft (validated; optimistic `version`; idempotent)
 *   PUT /marketing/site/publish    make the current draft live (idempotent; audited), then
 *                                  purge the academy's hosts from the apps/sites/sites cache (site-purge.ts)
 *   POST /marketing/site/share-image  attach an uploaded share image, answer its public address
 *   GET /sites/resolve?host&path   PUBLIC: the live site for a host (apps/sites/sites calls it)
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
  /** v1 from this editor; v2 once the Website editor saved (site-v2.ts). */
  draft: SiteDocument | SiteDocumentV2;
  published: SiteDocument | SiteDocumentV2 | null;
  version: number;
  updated_at: Date;
  published_at: Date | null;
  /** Migration 12: null = classic renderer, `v2`. */
  published_renderer: string | null;
  /** The last v1 published document / draft, kept when the Website editor took over. */
  classic_published: SiteDocument | null;
  classic_draft: SiteDocument | null;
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

const COLUMNS = `draft, published, version, updated_at, published_at, published_renderer,
  classic_published, classic_draft`;

async function readRow(em: EntityManager): Promise<SiteRow | null> {
  const [r] = await em.execute<SiteRow[]>(
    `SELECT ${COLUMNS} FROM site_documents WHERE tenant_id = ?::uuid`,
    [tid(em)],
  );
  return r ?? null;
}

const same = (a: SiteDocument | SiteDocumentV2 | null, b: SiteDocument | SiteDocumentV2 | null) =>
  JSON.stringify(a) === JSON.stringify(b);

/** This (v1) editor's refusal once the Website editor (v2) owns the draft (review F4). */
const V2_OWNS = "This website is edited in the Website editor";

async function starter(a: Caller): Promise<SiteDocument> {
  const { academy } = await tenancy.academyProfile({ tenantId: a.tenantID });
  const locale = (["en", "ar", "ru"] as const).find((l) => l === academy?.defaultLocale) ?? "en";
  return emptySite(academy?.name ?? "", locale);
}

function editorView(r: SiteRow | null, fallback: SiteDocument, a: Caller): SiteEditorWire {
  // Once the draft is v2 this editor shows the last classic copy, read-only: an older console
  // (a cached bundle, the desktop app) can neither crash on v2 nor save a v1 over it (F4).
  const v2 = !!r && isSiteV2(r.draft);
  const v1 = (d: SiteDocument | SiteDocumentV2 | null | undefined) =>
    d && !isSiteV2(d) ? d : null;
  const draft = v2
    ? (r.classic_draft ?? r.classic_published ?? fallback)
    : (v1(r?.draft) ?? fallback);
  const published = v2 ? (v1(r.published) ?? r.classic_published) : v1(r?.published);
  return {
    draft,
    published,
    unpublishedChanges: !same(draft, published),
    version: r?.version ?? 0,
    updatedAt: r ? new Date(r.updated_at).toISOString() : null,
    publishedAt: r?.published_at ? new Date(r.published_at).toISOString() : null,
    canEdit: !v2 && can(a, "site.content.edit", null),
  };
}

/** `GET /marketing/site` */
export const siteEditor = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/marketing/site" },
  async (): Promise<SiteEditorWire> =>
    guard(async () => {
      const a = editor();
      const r = await inTenant(a, readRow);
      return editorView(r, r && !isSiteV2(r.draft) ? r.draft : await starter(a), a);
    }),
);

interface SaveSiteRequest extends Idem {
  /** The version the editor loaded (0 for a site never saved). */
  version: number;
  draft: SiteDocument;
}

/** `PUT /marketing/site` — replace the draft. Nothing changes for visitors until publish. */
export const saveSite = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/marketing/site" },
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
        { tenant: a.tenantID, actor: idempotencyActor(a), op: "saveSite", key: req.idempotencyKey },
        () =>
          inTenant(a, async (em) => {
            const t = tid(em);
            const user = fromPublicId("user", a.userID);
            if (req.version !== 0 && isSiteV2((await readRow(em))?.draft))
              throw coded.failedPrecondition(
                "marketing_website_is_edited_in_website_editor",
                V2_OWNS,
              );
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
            return editorView(rows[0], req.draft, a);
          }),
      );
    }),
);

/** `PUT /marketing/site/publish` — the saved draft goes live (a repeat is a no-op). */
export const publishSite = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/marketing/site/publish" },
  async (req: Idem & { version: number }): Promise<SiteEditorWire> =>
    guard(async () => {
      const a = editor();
      // Which renderer the live copy uses is recorded now: the public site has no signed-in
      // caller to read the flag with (plan §11). Off = the classic renderer, exactly as before.
      const renderer = (await config.capabilityFlag({ key: "sites.renderer" })).on ? "v2" : null;
      const view = await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "publishSite",
          key: req.idempotencyKey,
        },
        () =>
          inTenant(a, async (em) => {
            const cur = await readRow(em);
            if (!cur)
              throw coded.failedPrecondition(
                "marketing_save_website_before_publishing_it",
                "Save the website before publishing it",
              );
            if (isSiteV2(cur.draft))
              throw coded.failedPrecondition(
                "marketing_website_is_edited_in_website_editor",
                V2_OWNS,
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
            // The document and the renderer together: a renderer change alone publishes (F4).
            if (same(cur.draft, cur.published) && (cur.published_renderer ?? null) === renderer)
              return editorView(cur, cur.draft, a);
            const [r] = await em.execute<SiteRow[]>(
              `UPDATE site_documents SET published = draft, published_renderer = ?,
                 published_by = ?, published_at = now()
               WHERE tenant_id = ?::uuid AND version = ?
               RETURNING ${COLUMNS}`,
              [renderer, fromPublicId("user", a.userID), tid(em), req.version],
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
            return editorView(r, cur.draft, a);
          }),
      );
      // After the commit, and on a repeat too (it retries a purge that failed). Best effort.
      await purgeSiteCache(a.tenantID);
      return view;
    }),
);

/** The files purpose of the website's share image (files `brand-assets.ts`). */
const SHARE_IMAGE_PURPOSE = "site_share_image";

export interface SiteShareImageWire {
  /**
   * The image's public https address (its EXIF-free 1024 px copy in the brand-assets bucket) for
   * `seo.ogImage`. It answers once the virus scan and the copy are done, usually seconds.
   */
  url: string;
}

/**
 * `POST /marketing/site/share-image` — the share image (ACA-712, SEO audit A5): the caller's own
 * `site_share_image` upload is attached to the academy, which makes files publish its derived copy,
 * and the address goes back for the editor to put in `seo.ogImage` (saved with the draft as any
 * address, so the domain rule `https://` and the renderers stay as they were). Nothing changes for
 * visitors until the site is published.
 */
export const attachSiteShareImage = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/site/share-image",
  },
  async (req: Idem & { fileId: string }): Promise<SiteShareImageWire> =>
    guard(async () => {
      const a = editor();
      if (typeof req.fileId !== "string" || !req.fileId.startsWith("fil_"))
        throw coded.invalidArgument("marketing_site_invalid_input", "Upload the image first");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "attachSiteShareImage",
          key: req.idempotencyKey,
        },
        async () => {
          // files refuses another member's upload (not_found) and any other purpose.
          const { files: attached } = await files.attachFiles({
            fileIds: [req.fileId],
            ownerId: a.tenantID,
            readers: [],
            purposes: [SHARE_IMAGE_PURPOSE],
          });
          const url = attached[0]?.url;
          if (!url)
            throw coded.failedPrecondition(
              "marketing_site_not_allowed_now",
              "This image can't be used as the share image. Upload a JPEG, PNG or WebP picture.",
            );
          return { url };
        },
      );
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
  /**
   * The classic (v1) document, or the v2 public view when `renderer` is `v2` (an organisation's
   * hub page is a v2 view with no pages and an `orgHub` part, site-hub.ts). The hub document is
   * listed first: the response is encoded by the first member that fits, so a hub keeps `orgHub`.
   */
  site: OrgHubDocument | SiteDocument | PublicSiteDocument;
  /**
   * Present (`v2`) only when the redesigned renderer must draw `site`, which then is v2's public
   * view (`safePublicSiteView`). Only for a caller that said it can (`accept=v2`); absent for
   * every classic answer, which is exactly as before.
   */
  renderer?: "v2";
  /** v2 only: the platform's words with this academy's own over the fixed list (site-words.ts). */
  words?: SiteWordsPayload;
  /** v2 only: the trial and VAT words the academy chose, from its records. */
  terms?: SiteTerms;
  /** v2 only: the policies the academy has published (privacy, refunds, terms). */
  policies?: PublicPolicies;
  /**
   * v2 only: the academy's Verified academy mark with the day it was last checked (site-marks.ts),
   * present only while the verification source says verified. Every page's header and footer
   * chip reads it; absent = no chip.
   */
  academyMark?: SiteAcademyMark;
  /**
   * The one canonical host of this site (SEO audit C1): the academy's verified website custom
   * domain when it has one, else its slug host. `apps/sites/sites` builds canonical, og:url, sitemap,
   * hreflang and JSON-LD ids from it, whichever host the visitor asked for.
   */
  primaryHost: string;
  /** When the live copy was published (ISO), for the sitemap's lastmod; null if unknown. */
  publishedAt: string | null;
  /**
   * True when the asked host is under an apex the sites have left (ADR-0021 §4): `apps/sites/sites`
   * answers a permanent redirect to `primaryHost` instead of the page.
   */
  moved: boolean;
}

/** The request host as tenancy reads it: lowercase, no port, no trailing dot. */
const normalHost = (raw: string): string =>
  raw.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");

/** Per visitor IP (apps/sites/sites forwards it) — the Worker caches, so this is generous. */
const RESOLVE_IP = { bucket: "site-resolve-ip", max: 600, windowMs: 600_000 };

export { publicFavicon } from "../functions/site-favicon.function";

export { liveDocument, type LiveRow } from "../functions/site-live-document.function";

/**
 * What the v2 public view may carry of the live document now (sites revamp): its pictures that
 * pass the photo rule (site-images.ts), its downloads that are clean PDFs (site-downloads.ts) and
 * the app the site promotes (site-app.ts). Only read when the caller gets the v2 view; any failure
 * leaves the part out (each lookup fails closed on its own).
 */
async function publicLookups(
  tenantId: string,
  slug: string,
  r: LiveRow & { data_salt?: string | null },
  acceptV2: boolean,
  zone = "UTC",
): Promise<{ images?: SiteImageLookup; extras?: SitePublicExtras }> {
  const p = r.published;
  if (!p || !acceptV2 || !(isSiteV2(p) || r.published_renderer === "v2")) return {};
  const doc = upgradeSite(p);
  const salt = r.data_salt;
  const [images, downloads, addOn, offers, socialGone] = await Promise.all([
    siteImageLookup(tenantId, doc),
    siteDownloadLookup(tenantId, doc),
    brandedAppOf(tenantId),
    // The bar's offer link: only while that offer is on the site (a missing salt: no link).
    salt
      ? liveOfferKeys(tenantId, doc, zone, (ref) => publicKey(salt, ref))
      : new Map<string, string>(),
    // A social card whose post the daily check found gone (site-post-checks.ts).
    gonePostsOf(tenantId, doc),
  ]);
  return {
    images,
    extras: { downloads, app: sitePromotedApp(addOn, doc, slug), offers, socialGone },
  };
}

/**
 * The live site for a host, or null (unknown host, inactive academy, never published, or a site
 * whose visibility keeps it from this visitor: coming soon, maintenance, or password without a
 * valid `access` value; site-visibility.ts). The visibility is enforced here, on the API.
 */
export async function publicSite(
  host: string,
  acceptV2 = false,
  access?: string,
): Promise<PublicSiteWire | null> {
  const { academy } = await tenancy.academyProfile({ siteHost: host });
  if (!academy) return null;
  if (!(await siteOpenTo(academy.id, access))) return null;
  const live = await withTenant(await getOrm(), { tenantID: academy.id }, async (em) => {
    const [r] = await em.execute<LiveRow[]>(
      `SELECT published, published_at, published_renderer, classic_published, data_salt
         FROM site_documents WHERE tenant_id = ?::uuid`,
      [tid(em)],
    );
    // A guardian who took their yes back: their quote is gone from what visitors get (site-asks.ts).
    return r
      ? { ...r, published: r.published && (await dropWithdrawnQuotes(em, r.published)) }
      : null;
  });
  const chosen = live
    ? liveDocument(
        live,
        acceptV2,
        await publicLookups(academy.id, academy.slug, live, acceptV2, academy.timezone ?? "UTC"),
      )
    : null;
  if (!live || !chosen) return null;
  if (chosen.v2 && chosen.dropped.length)
    warn("sites: parts of a published site failed the safety check and were dropped", {
      parts: chosen.dropped.slice(0, 20),
    });
  // The tenant is the one the host resolved to above, never client input.
  const { primary } = await tenancy.academySiteHosts({ tenantId: academy.id });
  const theme = academy.theme && {
    ...academy.theme,
    favicon: await publicFavicon(academy.id, academy.theme.favicon),
  };
  // The platform's words (the academy's own over the fixed list), its trial and VAT terms and its
  // published policies travel with the v2 view; a failure leaves them out, never the site.
  const extras =
    chosen.v2 && live.published_at
      ? await siteExtrasFor(academy.id, new Date(live.published_at)).catch(() => null)
      : null;
  // The Verified academy mark (v2 only), read by the one reader; any doubt is no mark.
  const academyMark = chosen.v2 ? await academyMarkOf(academy.id).catch(() => null) : null;
  return {
    academy: {
      slug: academy.slug,
      name: academy.name,
      logoUrl: academy.logoUrl,
      brandColor: academy.brandColor,
      defaultLocale: chosen.site.defaultLocale,
      country: academy.country,
      theme,
    },
    site: chosen.site,
    ...(chosen.v2 ? { renderer: "v2" as const } : {}),
    ...(extras ? { words: extras.words, terms: extras.terms, policies: extras.policies } : {}),
    ...(academyMark ? { academyMark } : {}),
    // The asked host is one of the academy's hosts (it resolved), so it is a safe last resort.
    primaryHost: primary ?? normalHost(host),
    publishedAt: live.published_at ? new Date(live.published_at).toISOString() : null,
    moved: isFormerSiteHost(host, envConfig().sites.formerApexes),
  };
}

/**
 * `GET /sites/resolve?host=` — PUBLIC on purpose: the academy's published website, which is
 * public content. Answers `not_found` for anything that isn't a live academy site, without
 * saying why: a site in a holding mode (coming soon, maintenance, password without access) is a
 * miss here too, and the Worker then asks `/sites/holding`. A password-mode site is answered only
 * with the visitor's access value (`X-Site-Access`, from the cookie the Worker set after a right
 * password; checked here, never trusted from the Worker). Rate-limited per IP.
 */
export const resolveSite = api(
  { expose: true, auth: false, method: "GET", path: "/sites/resolve", sensitive: true },
  async (req: {
    host: Query<"host">;
    /** `v2` from a sites Worker that can draw the redesigned site (plan §5.2); else classic. */
    accept?: Query<"accept">;
    /** The visitor's access value for a password-mode site (site-visibility.ts). */
    siteAccess?: Header<"X-Site-Access">;
  }): Promise<PublicSiteWire> =>
    guard(async () => {
      await hitIp(sendLimits, RESOLVE_IP);
      const host = (req.host ?? "").slice(0, 253);
      const v2 = req.accept === "v2";
      const access = req.siteAccess?.slice(0, 80);
      // A host that is no academy site may be an organisation's hub page (site-hub.ts).
      const site = host
        ? ((await publicSite(host, v2, access)) ?? (await publicHub(host, v2)))
        : null;
      if (!site) throw coded.notFound("marketing_site_not_found", "site not found");
      return site;
    }),
);
