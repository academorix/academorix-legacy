import { createHash, randomBytes } from "node:crypto";

import {
  SITE_LIVE_KINDS,
  isSiteV2,
  safePublicSiteView,
  sitePromotedApp,
  siteSafetyProblems,
  upgradeSite,
  type PublicSiteDocument,
  type SiteChoice,
  type SiteDocument,
  type SiteDocumentV2,
  type SiteLiveData,
  type SiteLocale,
  type SiteSectionV2,
} from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { APIError, api, type Header, type Query } from "encore.dev/api";
import { StructKeyspace, expireInSeconds } from "encore.dev/storage/cache";
import { commerce, config, files, iam, scheduling, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { academyRootOf, can, requirePermission } from "#lib/authz";
import { cluster } from "#lib/cache-cluster";
import type { TenantThemeInputWire } from "#lib/contracts/tenancy";
import { ALL_SITE_APEXES, type EnvConfig, envConfig } from "#lib/env-config";
import { coded, guard, withCode } from "#lib/errors";
import { hit, hitIp } from "#lib/rate-limit";
import { isSiteUrl } from "#lib/site-hosts";
import { sendLimits } from "../../../infra/cache";
import { getOrm } from "../../../database/orm";
import { inTenant, me, type Caller } from "../../campaigns/services/shared.service";
import { publicFavicon } from "./site.action";
import { brandedAppOf } from "./site-app.action";
import { gonePostsOf } from "./site-post-checks.action";
import { liveData, publicKey } from "./site-v2.action";
import { siteExtrasFor } from "./site-words.action";
import { tid } from "../../campaigns/services/tenant-sql.service";

/*
 * The Website editor's live preview (plan sites-builder-2026-11-12 §10, review F8):
 *
 *   POST   /marketing/site/v2/preview        mint (or renew) the caller's preview token
 *   POST   /marketing/site/v2/preview/view   trade the token for a 60 s view handle (the framed URL's)
 *   POST   /marketing/site/v2/preview/document  the same, for a document that is NOT saved (Start's
 *                                            template preview): checked like a draft save, held
 *                                            with the handle for 5 minutes, never stored
 *   DELETE /marketing/site/v2/preview        end the grant (the console calls it on sign-out)
 *   GET    /sites/preview?host=              PUBLIC, for the sites Worker: the DRAFT as the public would
 *                                            see it, authorised only by `X-Preview-Token` = a VIEW HANDLE
 *
 * A token is 32 random bytes, kept 10 minutes in marketing's cache under its SHA-256 (the cache
 * key never is the token), bound at mint to { tenant, user, console origin } and to the site's
 * publish stamp. It ends when it expires, on DELETE, when the site is published, reverted or
 * taken offline (the stamp moves), and when its user loses `site.content.edit` or the academy
 * loses `sites.builder` (both re-checked through iam and config on every read).
 *
 * The token never rides a URL (Cloudflare logs record URLs): the console sends it in a header to
 * `mintPreviewView`, which answers a handle, 24 random bytes kept 60 s under their SHA-256 and
 * bound to the token's grant hash. The framed address `/~preview/<handle>/…` carries the handle
 * only, and `GET /sites/preview` refuses anything but a live handle (a raw token is `not_found`).
 * No plaintext token or handle is stored anywhere, and nothing here logs one or a path. Mint, view
 * and read are all `sensitive: true`: Encore traces hold no payload or header of them.
 *
 * The grant is also STORED (`site_preview_grants`, migration 44, ACA-2463), and the stored row is
 * the source of truth: the view trade and the public read both refuse a grant without its row, and
 * DELETE ends the grant by deleting the member's rows (found by tenant + user, never through the
 * cache index) before it clears the cache entries. DELETE answers ok only when every cache entry
 * is cleared too; a cache error is an error to the caller (the stored grant has ended by then, so
 * the link refuses either way). The cache can lose a grant, never keep one alive.
 */

/** How long a token lives; a renewal starts the 10 minutes again. */
export const PREVIEW_TTL_SECONDS = 600;

/** What a token stands for. `since` is the site's publish stamp at mint ("" = never published). */
export interface PreviewGrant {
  tenant: string;
  user: string;
  consoleOrigin: string;
  since: string;
  /** Keys the draft's live items when the site has no data salt yet (never published). */
  salt: string;
  /** Epoch ms; checked as well as the cache expiry. */
  expiresAt: number;
}

/** Token hash → grant. Exported for the tests (an expired or foreign grant is seeded directly). */
export const previewGrants = new StructKeyspace<{ hash: string }, PreviewGrant>(cluster, {
  keyPattern: "marketing/site-preview/:hash",
  defaultExpiry: expireInSeconds(PREVIEW_TTL_SECONDS),
});

/**
 * The hash of the member's current token, so a renewal (which presents the token) can be matched
 * and DELETE can end the grant without the client sending anything back. Lives exactly as long
 * as the grant; holds no usable token (review L1). Only an index: DELETE never depends on it
 * (the stored grant is found by the member). Exported for the tests (an evicted key is deleted).
 */
export const previewOfMember = new StructKeyspace<
  { tenant: string; user: string },
  { hash: string }
>(cluster, {
  keyPattern: "marketing/site-preview-member/:tenant/:user",
  defaultExpiry: expireInSeconds(PREVIEW_TTL_SECONDS),
});

/** How long a view handle lives; one render makes several calls inside it. */
export const VIEW_HANDLE_TTL_SECONDS = 60;

/** What a handle stands for: the grant's hash (never a token), and its own end. */
export interface PreviewView {
  grant: string;
  /** Epoch ms; checked as well as the cache expiry. */
  expiresAt: number;
  /** A document shown instead of the saved draft (not saved; lives only with this handle). */
  document?: SiteDocumentV2;
}

/** How long a document handle lives (Start's preview pane re-mints while it is open). */
export const DOCUMENT_HANDLE_TTL_SECONDS = 300;

/** Document handle hash → view (a longer life than a draft handle; the same shape). */
export const previewDocuments = new StructKeyspace<{ hash: string }, PreviewView>(cluster, {
  keyPattern: "marketing/site-preview-document/:hash",
  defaultExpiry: expireInSeconds(DOCUMENT_HANDLE_TTL_SECONDS),
});

/** Handle hash → view. Exported for the tests (an expired or foreign handle is seeded directly). */
export const previewViews = new StructKeyspace<{ hash: string }, PreviewView>(cluster, {
  keyPattern: "marketing/site-preview-view/:hash",
  defaultExpiry: expireInSeconds(VIEW_HANDLE_TTL_SECONDS),
});

/** The cache key of a token (pure): its SHA-256, so a cache dump holds no usable token. */
export const tokenHash = (token: string): string =>
  createHash("sha256").update(token).digest("base64url");

/** 32 random bytes, base64url (43 characters). */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** 24 random bytes, base64url (32 characters): the shape that tells a handle from a token. */
const HANDLE = /^[A-Za-z0-9_-]{32}$/;

const SLUG = /^[a-z][a-z0-9-]{2,30}[a-z0-9]$/;

/**
 * The console origin a preview may be framed by, or null (pure; exported for tests). Exactly one
 * origin, spelled exactly as a browser sends it (no path, no default port, lower case), never an
 * academy website and never a wildcard:
 *
 *   local / test   `http://localhost:<port>` (the console dev and e2e servers)
 *   staging        the staging console host (`consoleUrl`; ADR 0014 §3: no tenant hosts there)
 *   production     `console.` (`consoleUrl`), or the caller's own workspace host
 *                  `https://<slug>.academorix.com` (ADR 0014 §1)
 *
 * A verified custom console domain is not accepted (yet): it would need tenancy's list here.
 */
export function previewConsoleOrigin(
  origin: string | null | undefined,
  env: Pick<EnvConfig, "name" | "consoleUrl" | "sessionCookieDomain">,
  slug: string | null | undefined,
): string | null {
  if (!origin) return null;
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return null;
  }
  if (parsed.origin !== origin || isSiteUrl(origin, ALL_SITE_APEXES)) return null;
  if (env.name === "local" || env.name === "test")
    return /^http:\/\/localhost:\d{2,5}$/.test(origin) ? origin : null;
  const allowed = new Set([new URL(env.consoleUrl).origin]);
  const apex = env.sessionCookieDomain;
  if (apex) {
    allowed.add(`https://console.${apex}`);
    if (slug && SLUG.test(slug)) allowed.add(`https://${slug}.${apex}`);
  }
  return allowed.has(origin) ? origin : null;
}

async function requireBuilder(): Promise<void> {
  if (!(await config.capabilityFlag({ key: "sites.builder" })).on)
    throw coded.failedPrecondition(
      "marketing_website_editor_is_not_available",
      "The Website editor isn't available for this academy",
    );
}

/** The site's publish stamp, as Postgres spells it ("" = never published or never saved). */
const stamp = (a: Caller) =>
  inTenant(a, async (em) => {
    const [r] = await em.execute<{ since: string }[]>(
      `SELECT COALESCE(published_at::text, '') AS since FROM site_documents WHERE tenant_id = ?::uuid`,
      [tid(em)],
    );
    return r?.since ?? "";
  });

const MINT = { bucket: "site-preview-mint", max: 120, windowMs: 600_000 };

export interface SitePreviewTokenWire {
  token: string;
  /** ISO time the token ends unless renewed. */
  expiresAt: string;
}

/**
 * `POST /marketing/site/v2/preview` — the caller's preview token: the same one renewed while the
 * request presents it (`X-Preview-Token`) and it is still good for this console origin and this
 * publish, else a new one (the old one ends). Only the token's hash is kept, so a renewal
 * without the current token mints a new one.
 * `site.content.edit` and `sites.builder`; the `Origin` must be one of this environment's console
 * origins.
 */
export const mintSitePreview = api(
  { expose: true, auth: true, sensitive: true, method: "POST", path: "/marketing/site/v2/preview" },
  async (req: {
    origin?: Header<"Origin">;
    /** The member's current token: present, it is renewed; absent or stale, a new one is minted. */
    current?: Header<"X-Preview-Token">;
  }): Promise<SitePreviewTokenWire> =>
    guard(async () => {
      const a = me();
      requirePermission(a, "site.content.edit", null);
      await requireBuilder();
      await hit(sendLimits, MINT, `${a.tenantID}:${a.userID}`);
      const { academy } = await tenancy.academyProfile({ tenantId: a.tenantID });
      const consoleOrigin = previewConsoleOrigin(req.origin, envConfig(), academy?.slug);
      if (!consoleOrigin)
        throw coded.permissionDenied(
          "marketing_open_website_editor_from_console",
          "Open the Website editor from the console to preview",
        );
      const since = await stamp(a);
      const member = { tenant: a.tenantID, user: a.userID };
      const expiresAt = Date.now() + PREVIEW_TTL_SECONDS * 1000;

      const current = await previewOfMember.get(member).catch(() => undefined);
      const held = current
        ? await previewGrants.get({ hash: current.hash }).catch(() => undefined)
        : undefined;
      // Renew only the token the caller presents, still good for this member, console origin and publish.
      const presented = req.current && TOKEN.test(req.current) ? req.current : null;
      const kept =
        presented &&
        current &&
        tokenHash(presented) === current.hash &&
        held &&
        held.tenant === a.tenantID &&
        held.user === a.userID &&
        held.consoleOrigin === consoleOrigin &&
        held.since === since &&
        held.expiresAt > Date.now()
          ? { token: presented, salt: held.salt }
          : null;

      // The store first: renew the kept grant's row (only while it still stands), else add a new
      // one; either way every other grant of this member ends here, whatever the cache holds.
      const fresh = randomBytes(32).toString("base64url");
      const { renewed, ended } = await storeMint(
        a,
        kept ? tokenHash(kept.token) : null,
        tokenHash(fresh),
        expiresAt,
      );
      const token = renewed && kept ? kept.token : fresh;
      const hash = tokenHash(token);
      // Their cache copies go too; the stored rows are gone already, so a miss here refuses anyway.
      const stale = new Set(ended);
      if (current && current.hash !== hash) stale.add(current.hash);
      for (const h of stale) await previewGrants.delete({ hash: h }).catch(() => undefined);

      const grant: PreviewGrant = {
        tenant: a.tenantID,
        user: a.userID,
        consoleOrigin,
        since,
        salt: renewed && kept ? kept.salt : randomBytes(24).toString("base64url"),
        expiresAt,
      };
      await previewGrants.set({ hash }, grant);
      await previewOfMember.set(member, { hash });
      return { token, expiresAt: new Date(expiresAt).toISOString() };
    }),
);

// --- the stored grant (ACA-2463): the source of truth ---------------------------------------------

/** A member's id as the store keeps it, or null when it is not a user id (nothing can match). */
function userUuid(id: string): string | null {
  try {
    return fromPublicId("user", id);
  } catch {
    return null;
  }
}

/**
 * Mint in the store, in the caller's tenant (AuthData, never request input): renew `keptHash`'s
 * row while it still stands, else add `freshHash`'s; then delete every other row of the member.
 * Answers whether the kept grant was renewed and the hashes of the grants that ended.
 */
async function storeMint(
  a: Caller,
  keptHash: string | null,
  freshHash: string,
  expiresAt: number,
): Promise<{ renewed: boolean; ended: string[] }> {
  const until = new Date(expiresAt).toISOString();
  return inTenant(a, async (em) => {
    const user = fromPublicId("user", a.userID);
    const renewed =
      keptHash !== null &&
      (
        await em.execute<{ token_hash: string }[]>(
          `UPDATE site_preview_grants SET expires_at = ?::timestamptz
            WHERE tenant_id = ?::uuid AND user_id = ?::uuid AND token_hash = ? AND expires_at > now()
            RETURNING token_hash`,
          [until, tid(em), user, keptHash],
        )
      ).length > 0;
    const hash = renewed && keptHash ? keptHash : freshHash;
    const ended = await em.execute<{ token_hash: string }[]>(
      `DELETE FROM site_preview_grants
        WHERE tenant_id = ?::uuid AND user_id = ?::uuid AND token_hash <> ?
        RETURNING token_hash`,
      [tid(em), user, hash],
    );
    if (!renewed)
      await em.execute(
        `INSERT INTO site_preview_grants (token_hash, tenant_id, user_id, expires_at, created_at)
         VALUES (?, ?::uuid, ?::uuid, ?::timestamptz, now())`,
        [hash, tid(em), user, until],
      );
    return { renewed, ended: ended.map((r) => r.token_hash) };
  });
}

/**
 * Whether the stored grant behind `hash` still stands for the grant's own tenant and member and
 * has not ended. A grant found only in the cache (evicted from the store, ended, or never stored)
 * is no grant. Errors are not swallowed: a failed read is never a yes.
 */
async function storedGrantStands(hash: string, g: PreviewGrant): Promise<boolean> {
  const user = userUuid(g.user);
  if (!user) return false;
  return withTenant(await getOrm(), { tenantID: g.tenant }, async (em) => {
    const [row] = await em.execute<{ ok: number }[]>(
      `SELECT 1 AS ok FROM site_preview_grants
        WHERE tenant_id = ?::uuid AND token_hash = ? AND user_id = ?::uuid AND expires_at > now()`,
      [tid(em), hash, user],
    );
    return !!row;
  });
}

/** The cache steps of ending a preview; the tests hand in failing ones. */
export interface PreviewCacheOps {
  /** The member index (only a hint: a failed read is "nothing more to clear"). */
  readMember(member: { tenant: string; user: string }): Promise<{ hash: string } | undefined>;
  deleteGrant(hash: string): Promise<unknown>;
  deleteMember(member: { tenant: string; user: string }): Promise<unknown>;
}

const previewCache: PreviewCacheOps = {
  readMember: (m) => previewOfMember.get(m),
  deleteGrant: (hash) => previewGrants.delete({ hash }),
  deleteMember: (m) => previewOfMember.delete(m),
};

/** One retry, then false: a cache step that fails twice is reported, never taken for done. */
async function twice(step: () => Promise<unknown>): Promise<boolean> {
  for (let i = 0; i < 2; i++) {
    try {
      await step();
      return true;
    } catch {
      // try once more
    }
  }
  return false;
}

const notEnded = () =>
  withCode(
    APIError.unavailable("The website preview couldn't be ended. Try again."),
    "marketing_preview_could_not_be_ended",
  );

/**
 * End the caller's preview, fail-closed (ACA-2463). The caller is the session's member (tenant and
 * user from AuthData, rule 10). First the store: every grant row of the member is deleted, found
 * by tenant + user, never through the cache index, so from here on no check of the token or its
 * handles can pass. Then the cache: the grants the store named, the one the index names (if it is
 * readable), and the index itself, each step tried twice. Resolves only when all of that is done;
 * a store error or a cache step that still fails throws, so the caller is never told "ok" falsely.
 */
export async function endMemberPreview(
  a: Caller,
  ops: PreviewCacheOps = previewCache,
): Promise<void> {
  const member = { tenant: a.tenantID, user: a.userID };
  const user = userUuid(a.userID);
  const ended = user
    ? await inTenant(a, (em) =>
        em.execute<{ token_hash: string }[]>(
          `DELETE FROM site_preview_grants WHERE tenant_id = ?::uuid AND user_id = ?::uuid
           RETURNING token_hash`,
          [tid(em), user],
        ),
      )
    : [];
  const hashes = new Set(ended.map((r) => r.token_hash));
  const indexed = await ops.readMember(member).catch(() => undefined);
  if (indexed?.hash) hashes.add(indexed.hash);
  const done = await Promise.all([
    ...[...hashes].map((hash) => twice(() => ops.deleteGrant(hash))),
    twice(() => ops.deleteMember(member)),
  ]);
  if (done.includes(false)) throw notEnded();
}

const VIEW = { bucket: "site-preview-view", max: 600, windowMs: 600_000 };

export interface SitePreviewViewWire {
  /** The one segment of the framed URL `/~preview/<handle>/…`; works for 60 s. */
  handle: string;
  /** ISO time the handle ends. */
  expiresAt: string;
}

/**
 * `POST /marketing/site/v2/preview/view` — trade the member's preview token (`X-Preview-Token`)
 * for a view handle. The token is checked as `sitePreview` checks it: its grant exists and is not
 * expired, it is this member's, and they may still edit the site with `sites.builder` on. Every
 * miss is `not_found`. Several handles may live at once.
 */
export const mintPreviewView = api(
  {
    expose: true,
    auth: true,
    sensitive: true,
    method: "POST",
    path: "/marketing/site/v2/preview/view",
  },
  async (req: { token?: Header<"X-Preview-Token"> }): Promise<SitePreviewViewWire> =>
    guard(async () => {
      const a = me();
      await hit(sendLimits, VIEW, `${a.tenantID}:${a.userID}`);
      const token = req.token ?? "";
      if (!TOKEN.test(token)) throw notFound();
      const hash = tokenHash(token);
      const g = await previewGrants.get({ hash }).catch(() => undefined);
      if (!g || g.expiresAt <= Date.now() || g.tenant !== a.tenantID || g.user !== a.userID)
        throw notFound();
      if (!(await storedGrantStands(hash, g))) throw notFound();
      // On the academy root: the website is the academy's, never a branch's (ACA-2649).
      if (!can(a, "site.content.edit", academyRootOf(a))) throw notFound();
      if (!(await config.capabilityFlag({ key: "sites.builder" })).on) throw notFound();
      const handle = randomBytes(24).toString("base64url");
      const expiresAt = Date.now() + VIEW_HANDLE_TTL_SECONDS * 1000;
      await previewViews.set({ hash: tokenHash(handle) }, { grant: hash, expiresAt });
      return { handle, expiresAt: new Date(expiresAt).toISOString() };
    }),
);

const DOCUMENT = { bucket: "site-preview-document", max: 120, windowMs: 600_000 };

/**
 * `POST /marketing/site/v2/preview/document` — a view handle for a document that is not saved
 * (EditorStart's live preview of a template). The token is checked as `mintPreviewView` checks
 * it; the document is checked as a draft save checks it (schema 2 and the safety rules; chosen
 * records are filtered as the member when drawn, as for the draft). It is kept with the handle in
 * marketing's cache for 5 minutes and never written to the database. Every miss is `not_found`.
 */
export const mintPreviewDocument = api(
  {
    expose: true,
    auth: true,
    sensitive: true,
    method: "POST",
    path: "/marketing/site/v2/preview/document",
  },
  async (req: {
    token?: Header<"X-Preview-Token">;
    document: SiteDocumentV2;
  }): Promise<SitePreviewViewWire> =>
    guard(async () => {
      const a = me();
      await hit(sendLimits, DOCUMENT, `${a.tenantID}:${a.userID}`);
      const token = req.token ?? "";
      if (!TOKEN.test(token)) throw notFound();
      const hash = tokenHash(token);
      const g = await previewGrants.get({ hash }).catch(() => undefined);
      if (!g || g.expiresAt <= Date.now() || g.tenant !== a.tenantID || g.user !== a.userID)
        throw notFound();
      if (!can(a, "site.content.edit", academyRootOf(a))) throw notFound();
      if (!(await config.capabilityFlag({ key: "sites.builder" })).on) throw notFound();
      if (!isSiteV2(req.document))
        throw coded.invalidArgument("marketing_site_schema_unsupported", "schema: must be 2");
      const problems = siteSafetyProblems(req.document);
      if (problems.length)
        throw coded.invalidArgument("marketing_site_invalid_input", problems[0]!);
      if (JSON.stringify(req.document).length > 512_000)
        throw coded.invalidArgument("marketing_site_invalid_input", "The document is too large");
      const handle = randomBytes(24).toString("base64url");
      const expiresAt = Date.now() + DOCUMENT_HANDLE_TTL_SECONDS * 1000;
      await previewDocuments.set(
        { hash: tokenHash(handle) },
        { grant: hash, expiresAt, document: req.document },
      );
      return { handle, expiresAt: new Date(expiresAt).toISOString() };
    }),
);

/**
 * `DELETE /marketing/site/v2/preview` — end the caller's preview grant now (sign-out, closing the
 * editor); the view handles minted from it stop resolving. Needs no permission or flag: ending your own access must always work.
 * Fail-closed (ACA-2463, `endMemberPreview`): ok only once the stored grant and every cache entry
 * are gone; otherwise `unavailable` (`marketing_preview_could_not_be_ended`) or the store's error.
 */
export const endSitePreview = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "DELETE",
    path: "/marketing/site/v2/preview",
  },
  async (): Promise<void> => guard(() => endMemberPreview(me())),
);

// --- the public read (the sites Worker) ----------------------------------------------------------

/** The draft as the sites Worker draws it on `/~preview/<handle>/…`. */
export interface SitePreviewWire {
  /** The academy fields `/sites/resolve` sends with a v2 site: the live brand, with the member's staged brand laid over it. */
  academy: {
    slug: string;
    name: string;
    logoUrl: string | null;
    brandColor: string;
    defaultLocale: SiteLocale;
    country: string | null;
    theme: TenantThemeInputWire | null;
  };
  /** The draft through `upgradeSite` → the public view (hidden parts and every ref dropped). */
  site: PublicSiteDocument;
  renderer: "v2";
  primaryHost: string;
  /** Always null: a draft has not been published. */
  publishedAt: string | null;
  /** Always false: a preview is never redirected. */
  moved: boolean;
  /** Live data for the draft's choices, limited to what the token's member may choose. */
  live: SiteLiveData;
  /** The one origin allowed to frame the preview (`frame-ancestors`, the bridge's postMessage). */
  consoleOrigin: string;
}

const PREVIEW_IP = { bucket: "site-preview-ip", max: 600, windowMs: 600_000 };
const PREVIEW_TENANT = { bucket: "site-preview-tenant", max: 3000, windowMs: 600_000 };

const notFound = () => coded.notFound("marketing_site_not_found", "site not found");

const normalHost = (raw: string): string =>
  raw.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");

/**
 * The token's member as AuthData, with grants from iam as they are now (never the copy from
 * mint): calls made with it are decided by each owner exactly as for the signed-in member.
 */
async function memberAuth(g: PreviewGrant): Promise<AuthData> {
  const r = await iam.resolve({ userID: g.user, tenantID: g.tenant });
  return {
    userID: g.user,
    personID: null,
    method: "bearer",
    sessionRef: null,
    actorLabel: "Website preview",
    tenantID: g.tenant,
    activeScopePath: null,
    grants: r.grants,
    grantedPaths: r.grantedPaths,
    permissions: [],
    grantsVersion: r.version,
  };
}

/**
 * The staged brand laid over the live one, for the editor's preview only (plan §7.2: the editor
 * previews what Publish will produce). Only colours, radius and logos; a staged logo is used only
 * when it is already public (an `https` address, or a `fil_` ref the public brand-asset read
 * answers), else the live logo stays, so a private file's URL never leaves. Pure but for that read.
 */
export async function withStagedBrand<A extends SitePreviewWire["academy"]>(
  academy: A,
  tenantId: string,
  staged: { theme: TenantThemeInputWire; brandColor: string | null } | null,
): Promise<A> {
  if (!staged) return academy;
  const t = staged.theme;
  const pub = async (v: string | null | undefined): Promise<string | null> => {
    if (!v) return null;
    if (v.startsWith("https://")) return v;
    if (!v.startsWith("fil_")) return null;
    return (await files.publicBrandAsset({ tenantId, fileId: v }).catch(() => ({ url: null }))).url;
  };
  const [light, dark] = await Promise.all([pub(t.logo.light), pub(t.logo.dark)]);
  const live = academy.theme;
  const base = live ?? t;
  return {
    ...academy,
    logoUrl: light ?? academy.logoUrl,
    brandColor: staged.brandColor ?? academy.brandColor,
    theme: {
      ...base,
      primary: t.primary,
      accent: t.accent,
      radius: t.radius,
      logo: {
        light: light ?? live?.logo.light ?? null,
        dark: dark ?? live?.logo.dark ?? null,
      },
    },
  };
}

type FeesChoices = { offers?: SiteChoice[]; camps?: SiteChoice[] };

/** The live sections of a document (hidden ones too: their choices are filtered the same way). */
const liveSectionsOf = (doc: SiteDocumentV2) =>
  doc.pages.flatMap((p) =>
    p.sections.filter((s): s is SiteSectionV2 & { items: SiteChoice[] } =>
      (SITE_LIVE_KINDS as readonly string[]).includes(s.kind),
    ),
  );

/**
 * The draft with every choice the member may not make removed, and fees off when commerce says
 * so (review F6). Unlike a save, nothing is refused: the preview simply shows less.
 */
export async function choosableDraft(doc: SiteDocumentV2, as: AuthData): Promise<SiteDocumentV2> {
  const sections = liveSectionsOf(doc);
  const refs = (kinds: string[]) => [
    ...new Set(
      sections.filter((s) => kinds.includes(s.kind)).flatMap((s) => s.items.map((c) => c.ref)),
    ),
  ];
  const structural = refs(["programmes", "schedule", "branches"]);
  const trials = refs(["trials"]);
  // Plans, offers and camps are all fees: one rule, commerce's (site-data.ts).
  const plans = [
    ...new Set([
      ...refs(["fees"]),
      ...sections
        .flatMap((s) => [
          ...((s as unknown as FeesChoices).offers ?? []),
          ...((s as unknown as FeesChoices).camps ?? []),
        ])
        .map((c) => c.ref),
    ]),
  ];
  const staff = refs(["coaches"]);
  const opts = { authData: as };
  const [t, sch, com, stf] = await Promise.all([
    structural.length ? tenancy.siteChoicesAllowed({ refs: structural }, opts) : { allowed: [] },
    trials.length ? scheduling.siteChoicesAllowed({ refs: trials }, opts) : { allowed: [] },
    commerce.siteChoicesAllowed({ refs: plans }, opts),
    staff.length ? tenancy.siteStaffChoicesAllowed({ refs: staff }, opts) : { allowed: [] },
  ]);
  const ok = new Set([...t.allowed, ...sch.allowed, ...com.allowed, ...stf.allowed]);
  return {
    ...doc,
    pages: doc.pages.map((p) => ({
      ...p,
      sections: p.sections.map((s) => {
        if (!(SITE_LIVE_KINDS as readonly string[]).includes(s.kind)) return s;
        const live = s as SiteSectionV2 & { items: SiteChoice[]; showFee?: boolean };
        const fees = live as unknown as FeesChoices;
        return {
          ...live,
          items: live.items.filter((c) => ok.has(c.ref)),
          ...(live.kind === "programmes" ? { showFee: !!live.showFee && com.fees } : {}),
          ...(live.kind === "fees" && fees.offers
            ? { offers: fees.offers.filter((c) => ok.has(c.ref)) }
            : {}),
          ...(live.kind === "fees" && fees.camps
            ? { camps: fees.camps.filter((c) => ok.has(c.ref)) }
            : {}),
        } as SiteSectionV2;
      }),
    })),
  };
}

interface DraftRow {
  draft: SiteDocument | SiteDocumentV2 | null;
  data_salt: string | null;
}

/**
 * The draft, read only while the token's publish stamp still matches: a publish, revert or
 * take-down since mint returns no draft (the token has ended), without reading the document.
 */
async function draftFor(g: PreviewGrant): Promise<DraftRow | null> {
  const r = await withTenant(await getOrm(), { tenantID: g.tenant }, async (em) => {
    const [row] = await em.execute<DraftRow[]>(
      `SELECT CASE WHEN COALESCE(published_at::text, '') = ? THEN draft END AS draft, data_salt
         FROM site_documents WHERE tenant_id = ?::uuid`,
      [g.since, tid(em)],
    );
    return row ?? null;
  });
  return r?.draft ? r : null;
}

/**
 * For a document handle: the site's data salt while the token's publish stamp still matches (a
 * site never saved has no row: the grant's salt keys the live items). Null = the token ended.
 */
async function saltFor(g: PreviewGrant): Promise<DraftRow | null> {
  return withTenant(await getOrm(), { tenantID: g.tenant }, async (em) => {
    const [row] = await em.execute<{ since: string; data_salt: string | null }[]>(
      `SELECT COALESCE(published_at::text, '') AS since, data_salt
         FROM site_documents WHERE tenant_id = ?::uuid`,
      [tid(em)],
    );
    if (!row) return g.since === "" ? { draft: null, data_salt: null } : null;
    return row.since === g.since ? { draft: null, data_salt: row.data_salt } : null;
  });
}

/**
 * `GET /sites/preview?host=` — PUBLIC on purpose, for the sites Worker only in practice: the view
 * handle in `X-Preview-Token` (a header, never the query) is the whole authorisation; a raw token
 * there is `not_found`, so the long-lived token can't be used through a URL. Every miss answers
 * the same `not_found` BEFORE any draft is read: no or malformed token, unknown or expired token,
 * a host of another academy, a member who lost `site.content.edit`, an academy without
 * `sites.builder`, and a publish since mint. Rate-limited per IP and per academy; never cached.
 */
export const sitePreview = api(
  { expose: true, auth: false, sensitive: true, method: "GET", path: "/sites/preview" },
  async (req: {
    host: Query<"host">;
    token?: Header<"X-Preview-Token">;
  }): Promise<SitePreviewWire> =>
    guard(async () => {
      await hitIp(sendLimits, PREVIEW_IP);
      const handle = req.token ?? "";
      const host = (req.host ?? "").slice(0, 253);
      if (!HANDLE.test(handle) || !host) throw notFound();
      const view =
        (await previewViews.get({ hash: tokenHash(handle) }).catch(() => undefined)) ??
        (await previewDocuments.get({ hash: tokenHash(handle) }).catch(() => undefined));
      if (!view || view.expiresAt <= Date.now()) throw notFound();
      const g = await previewGrants.get({ hash: view.grant }).catch(() => undefined);
      if (!g || g.expiresAt <= Date.now()) throw notFound();
      // The stored grant decides (ACA-2463): an ended preview refuses even while a copy is cached.
      if (!(await storedGrantStands(view.grant, g))) throw notFound();
      // The host's academy must be the token's: tenant from the host lookup, never the request.
      const { academy } = await tenancy.academyProfile({ siteHost: host });
      if (!academy || academy.id !== g.tenant) throw notFound();
      await hit(sendLimits, PREVIEW_TENANT, g.tenant);
      const as = await memberAuth(g);
      if (!can(as, "site.content.edit", null)) throw notFound();
      if (!(await config.capabilityFlag({ key: "sites.builder" }, { authData: as })).on)
        throw notFound();
      const row = view.document ? await saltFor(g) : await draftFor(g);
      if (!row || (!view.document && !row.draft)) throw notFound();

      const draft = upgradeSite(view.document ?? row.draft!);
      // The app the draft would promote (canvas EditorApp's live preview). Pictures and files stay
      // out: their public paths serve only what is live.
      const app = sitePromotedApp(await brandedAppOf(g.tenant), draft, academy.slug);
      // The bar shows whatever its dates say; the editor's panel tells the state (EditorAnnouncementBar).
      const socialGone = await gonePostsOf(g.tenant, draft);
      const safe = safePublicSiteView(draft, undefined, {
        app,
        announcementAlways: true,
        socialGone,
      });
      if (!safe) throw notFound();
      const chosen = await choosableDraft(draft, as);
      const [{ academy: profile }, { primary }] = await Promise.all([
        tenancy.academyProfile({ tenantId: g.tenant }),
        tenancy.academySiteHosts({ tenantId: g.tenant }),
      ]);
      const data = await liveData(
        g.tenant,
        chosen,
        row.data_salt ?? g.salt,
        profile?.timezone ?? "UTC",
      );
      // The bar's offer link, when that offer is among the draft's live offers (as on the live site).
      const salt = row.data_salt ?? g.salt;
      const offerRef = chosen.announcement?.offerRef;
      const offerKeys = new Map<string, string>(
        offerRef &&
          data.sections.some((s) => s.offers?.some((i) => i.key === publicKey(salt, offerRef)))
          ? [[offerRef, publicKey(salt, offerRef)]]
          : [],
      );
      const siteView = offerKeys.size
        ? (safePublicSiteView(draft, undefined, {
            app,
            announcementAlways: true,
            offers: offerKeys,
            socialGone,
          })?.view ?? safe.view)
        : safe.view;
      // Only what the preview draws: a hidden section's data stays behind.
      const shown = new Set(safe.view.pages.flatMap((p) => p.sections.map((s) => s.id)));
      const theme = academy.theme && {
        ...academy.theme,
        favicon: await publicFavicon(academy.id, academy.theme.favicon),
      };
      // The staged brand, as tenancy would apply it for this member (never for the public reads).
      const staged = await tenancy
        .previewThemeDraft({}, { authData: as })
        .then((r) => r.draft)
        .catch(() => null);
      const shownAcademy = await withStagedBrand(
        {
          slug: academy.slug,
          name: academy.name,
          logoUrl: academy.logoUrl,
          brandColor: academy.brandColor,
          defaultLocale: safe.view.defaultLocale,
          country: academy.country,
          theme,
        },
        g.tenant,
        staged,
      );
      // The draft's words, trial and VAT terms and policies: what the member has written and not yet
      // published shows (the overrides' draft text, the draft policy over the live one). A failure
      // leaves them out and the preview falls back to the platform's defaults.
      const extras = await siteExtrasFor(g.tenant, null, { draft: true }).catch(() => null);
      return {
        academy: shownAcademy,
        site: siteView,
        renderer: "v2" as const,
        primaryHost: primary ?? normalHost(host),
        publishedAt: null,
        moved: false,
        live: {
          ...data,
          sections: data.sections.filter((s) => shown.has(s.sectionId)),
          ...(extras
            ? { words: extras.words, terms: extras.terms, policies: extras.policies }
            : {}),
        },
        consoleOrigin: g.consoleOrigin,
      };
    }),
);
