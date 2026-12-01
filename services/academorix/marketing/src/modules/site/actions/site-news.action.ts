import { randomBytes } from "node:crypto";

import {
  NEWS_ID,
  NEWS_SLUG,
  SITE_LOCALES,
  SITE_NEWS_LIMITS,
  isSiteNewsTopic,
  newsBodyImageKeys,
  newsConsentOf,
  newsSlug,
  newsTopicCounts,
  publicNewsPost,
  publicNewsSummary,
  siteNewsLive,
  siteNewsProblems,
  siteNewsShownStatus,
  type NewsImageLookup,
  type PublicNewsAuthor,
  type PublicNewsList,
  type PublicNewsPostWire,
  type SiteDocumentV2,
  type SiteImage,
  type SiteLocale,
  type SiteNewsAuthor,
  type SiteNewsListWire,
  type SiteNewsPost,
  type SiteNewsPostInput,
  type SiteNewsPostWire,
  type SiteText,
} from "@academorix/domain";
import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import { config, tenancy } from "~encore/clients";

import { requirePermission } from "#lib/authz";
import { coded, guard, withCode } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { hit, hitIp } from "#lib/rate-limit";
import { recordAudit } from "../../marketing/functions/audit-publish.function";
import { idempotencyStore, sendLimits } from "../../../infra/cache";
import { getOrm } from "../../../database/orm";
import {
  inTenant,
  me,
  namesOf,
  rootOf,
  type Caller,
} from "../../campaigns/services/shared.service";
import { liveDocument } from "../functions/site-live-document.function";
import { coachesLive } from "../services/site-coaches.service";
import { coachVerified } from "../services/site-marks.service";
import { consentsFor, siteImageLookup } from "./site-images.action";
import {
  isoOf,
  livePosts,
  NEWS_COLUMNS,
  type NewsRow,
} from "../services/site-news-pictures.service";
import { purgeSiteCache } from "../services/site-purge.service";
import { siteOpenTo } from "./site-visibility.action";
import { tid } from "../../campaigns/services/tenant-sql.service";

/*
 * News on an academy website (sites revamp, canvas SiteNews, SiteNewsPost, SiteNewsMore; SitesMap
 * "News · Authored · /news"). Staff write short posts in the Website editor; a post publishes on
 * its own button or at a set time, apart from the site's publish.
 *
 *   GET    /marketing/site/v2/news                  the posts, newest change first (editor)
 *   POST   /marketing/site/v2/news                  a new draft post
 *   GET    /marketing/site/v2/news/:id              one post
 *   PUT    /marketing/site/v2/news/:id              save it (the version guard)
 *   POST   /marketing/site/v2/news/:id/publish      publish now, or schedule it (`at`)
 *   POST   /marketing/site/v2/news/:id/unpublish    back to a draft (off the site at once)
 *   DELETE /marketing/site/v2/news/:id              delete it
 *   GET    /sites/news?host=&topic=&limit=&offset=  PUBLIC: the live posts, newest first, topics
 *   GET    /sites/news/post?host=&slug=             PUBLIC: one live post and three to keep reading
 *
 * Posts are the academy's own words. No person's data leaves: the author is a staff member shown
 * only while their own "Show me on the academy website" answer is yes, they still hold a staff
 * role and have an active record (the coaches rule, `coachesLive`), with the name and role line
 * the editor typed and the APPROVED official photo; a picture follows the site picture rule (a
 * picture of athletes is public only while every tagged athlete consents; the tags never leave).
 *
 * Editors: owners and admins (`site.content.edit`) behind `sites.builder`, like the Website
 * editor. Tenant from the session (editor) or from the host (public), never from the request.
 * Audited with ids only (never a title or words). Rate-limited per academy (writes) and per IP
 * and academy (public reads).
 */

/** Public reads per visitor IP: a page asks once or twice. */
export const NEWS_IP = { bucket: "site-news-ip", max: 600, windowMs: 600_000 };
/** Public reads per academy. */
export const NEWS_TENANT = { bucket: "site-news-tenant", max: 6000, windowMs: 600_000 };
/** Editor writes per academy (the editor autosaves drafts). */
export const NEWS_WRITE = { bucket: "site-news-write", max: 1200, windowMs: 600_000 };

const DAY_MS = 24 * 60 * 60 * 1000;

const editor = (): Caller => {
  const a = me();
  requirePermission(a, "site.content.edit", null);
  return a;
};

async function requireBuilder(): Promise<void> {
  if (!(await config.capabilityFlag({ key: "sites.builder" })).on)
    throw coded.failedPrecondition(
      "marketing_website_editor_is_not_available",
      "The Website editor isn't available for this academy",
    );
}

const problem = (problems: string[]) =>
  withCode(
    APIError.invalidArgument(problems[0]!).withDetails({ problems: problems.slice(0, 20) }),
    "marketing_site_invalid_input",
  );

const notFound = () => coded.notFound("marketing_site_not_found", "That post isn't here");

const changed = () =>
  coded.aborted(
    "marketing_website_changed_reload_and_try_again",
    "The post changed — reload and try again",
  );

const json = (d: unknown) => JSON.stringify(d);
const newId = () => `nws_${randomBytes(9).toString("base64url")}`;
/** A pg array literal of already-validated keys (the ORM would expand a JS array). */
const pgArray = (xs: readonly string[]): string => `{${xs.join(",")}}`;

// --- rows ------------------------------------------------------------------------------------

type Row = NewsRow;
const COLUMNS = NEWS_COLUMNS;
const iso = isoOf;

const inputOf = (r: Row): SiteNewsPostInput => ({
  title: r.title ?? {},
  topic: r.topic,
  body: r.body ?? {},
  cover: r.cover ?? null,
  images: Array.isArray(r.images) ? r.images : [],
  author: r.author ?? null,
  links: Array.isArray(r.links) ? r.links : [],
});

/** The pictures a post shows the public: its cover and the body pictures it names. */
function shownPictures(r: Row): SiteImage[] {
  const used = new Set(newsBodyImageKeys(r.body));
  return [
    ...(r.cover ? [r.cover] : []),
    ...(Array.isArray(r.images) ? r.images : []).filter((i) => used.has(i.key)),
  ];
}

/** The athletes' photo answers now for every picture the posts show (one read; fails closed). */
const consentsOfPosts = (tenantId: string, rows: readonly Row[]) =>
  consentsFor(
    tenantId,
    rows.flatMap((r) =>
      shownPictures(r).flatMap((i) => (i.people === "athletes" ? (i.athletes ?? []) : [])),
    ),
  );

function toWire(
  r: Row,
  names: Map<string, string>,
  defaultLocale: SiteLocale,
  now: Date,
  consents: ReadonlyMap<string, boolean>,
): SiteNewsPostWire {
  const post: SiteNewsPost = {
    ...inputOf(r),
    id: r.id,
    slug: r.slug,
    status: r.status,
    publishAt: iso(r.publish_at),
    publishedAt: iso(r.published_at),
    version: r.version,
    updatedAt: iso(r.updated_at)!,
  };
  const states = shownPictures(r).map((i) => newsConsentOf(i, consents)!.state);
  const blocked = states.filter((s) => s === "blocked").length;
  return {
    ...post,
    coverConsent: newsConsentOf(r.cover, consents),
    pictures: { total: states.length, cleared: states.length - blocked, blocked },
    shownStatus: siteNewsShownStatus(post, now),
    editedBy: names.get(toPublicId("user", r.updated_by)) ?? null,
    publishProblems: [
      ...siteNewsProblems(inputOf(r), { complete: true, defaultLocale }),
      ...consentProblems(r, consents),
    ],
  };
}

/**
 * What photo consent still blocks (empty = fine): a picture that shows an athlete whose family has
 * not said yes to photos is hidden on the site, so Publish (and Schedule) is refused until it is
 * replaced (board EditorNewsPost "picture blocked for missing photo consent").
 */
function consentProblems(r: Row, consents: ReadonlyMap<string, boolean>): string[] {
  const out: string[] = [];
  if (newsConsentOf(r.cover, consents)?.state === "blocked")
    out.push("cover: a child in this picture has no photo consent. Choose another picture");
  const used = new Set(newsBodyImageKeys(r.body));
  (Array.isArray(r.images) ? r.images : []).forEach((i, k) => {
    if (used.has(i.key) && newsConsentOf(i, consents)?.state === "blocked")
      out.push(
        `images[${k}]: a child in this picture has no photo consent. Choose another picture`,
      );
  });
  return out;
}

async function wires(
  tenantId: string,
  rows: Row[],
  defaultLocale: SiteLocale,
): Promise<SiteNewsPostWire[]> {
  const [names, consents] = await Promise.all([
    namesOf(rows.map((r) => toPublicId("user", r.updated_by))),
    consentsOfPosts(tenantId, rows),
  ]);
  const now = new Date();
  return rows.map((r) => toWire(r, names, defaultLocale, now, consents));
}

async function readRow(em: EntityManager, id: string): Promise<Row> {
  if (!NEWS_ID.test(id)) throw notFound();
  const [r] = await em.execute<Row[]>(
    `SELECT ${COLUMNS} FROM site_news_posts WHERE tenant_id = ?::uuid AND id = ?`,
    [tid(em), id],
  );
  if (!r) throw notFound();
  return r;
}

/** The site's language: the draft's (or the live copy's), else English. */
async function siteLocale(em: EntityManager): Promise<SiteLocale> {
  const [r] = await em.execute<{ locale: string | null }[]>(
    `SELECT COALESCE(draft->>'defaultLocale', published->>'defaultLocale') AS locale
       FROM site_documents WHERE tenant_id = ?::uuid`,
    [tid(em)],
  );
  const l = r?.locale;
  return SITE_LOCALES.find((x) => x === l) ?? "en";
}

async function timeZoneOf(tenantId: string): Promise<string> {
  const { academy } = await tenancy.academyProfile({ tenantId });
  return academy?.timezone ?? "UTC";
}

// --- checks on a save ------------------------------------------------------------------------

/** The input as stored: only known keys, so nothing unknown rides along in the jsonb. */
function clean(p: SiteNewsPostInput): SiteNewsPostInput {
  const pic = (i: SiteImage | null | undefined): SiteImage | null =>
    i && typeof i === "object"
      ? {
          key: i.key,
          alt: i.alt ?? {},
          people: i.people,
          ...(Array.isArray(i.athletes) ? { athletes: [...i.athletes] } : {}),
          ...(i.focal ? { focal: { x: i.focal.x, y: i.focal.y } } : {}),
        }
      : null;
  return {
    title: p.title ?? {},
    topic: p.topic,
    body: p.body ?? {},
    cover: pic(p.cover),
    images: (Array.isArray(p.images) ? p.images : []).flatMap((i) => pic(i) ?? []),
    author: p.author
      ? {
          ref: p.author.ref,
          label: p.author.label ?? {},
          ...(p.author.role ? { role: p.author.role } : {}),
        }
      : null,
    links: (Array.isArray(p.links) ? p.links : []).map((l) => ({
      label: l?.label ?? {},
      href: l?.href,
    })),
  };
}

/** Shapes and limits, the pictures are this academy's, the author is staff the caller may choose. */
async function checkInput(a: Caller, p: SiteNewsPostInput, locale: SiteLocale): Promise<void> {
  if (!p || typeof p !== "object") throw problem(["post: not a post"]);
  const problems = siteNewsProblems(p, { complete: false, defaultLocale: locale });
  if (problems.length) throw problem(problems);
  const keys = [
    ...new Set([
      ...(p.cover ? [p.cover.key] : []),
      ...p.images.map((i) => i.key),
      ...newsBodyImageKeys(p.body),
    ]),
  ];
  if (keys.length) {
    const have = await inTenant(a, (em) =>
      em.execute<{ key: string }[]>(
        `SELECT key FROM site_images WHERE tenant_id = ?::uuid AND key = ANY(?::text[])`,
        [tid(em), pgArray(keys)],
      ),
    );
    const known = new Set(have.map((r) => r.key));
    const missing = keys.filter((k) => !known.has(k));
    if (missing.length) throw problem([`pictures: ${missing[0]} is not a picture of this website`]);
  }
  if (p.author) {
    const { allowed } = await tenancy.siteStaffChoicesAllowed({ refs: [p.author.ref] });
    if (!allowed.includes(p.author.ref))
      throw coded.permissionDenied(
        "marketing_you_cannot_choose_that_record",
        "You can't choose that member of staff",
      );
  }
}

/** A slug no other post of this academy has: the title's, else `post-…`, with -2, -3 … */
async function freeSlug(em: EntityManager, title: SiteText, locale: SiteLocale, id: string) {
  const base =
    newsSlug(title?.[locale]) ||
    newsSlug(Object.values(title ?? {}).find((v) => newsSlug(v))) ||
    `post-${id
      .slice(4)
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "")}`.slice(0, 24);
  const taken = new Set(
    (
      await em.execute<{ slug: string }[]>(
        `SELECT slug FROM site_news_posts WHERE tenant_id = ?::uuid AND id <> ? AND slug LIKE ?`,
        [tid(em), id, `${base.slice(0, 70)}%`],
      )
    ).map((r) => r.slug),
  );
  if (!taken.has(base)) return base;
  for (let n = 2; n < 1000; n++) {
    const s = `${base.slice(0, SITE_NEWS_LIMITS.slug - 4).replace(/-+$/, "")}-${n}`;
    if (!taken.has(s) && NEWS_SLUG.test(s)) return s;
  }
  return `post-${randomBytes(6).toString("hex")}`;
}

async function audit(
  a: Caller,
  action: string,
  id: string,
  key: string,
  extra: { field: string; after: string }[] = [],
) {
  await recordAudit(a, a.tenantID, {
    action,
    scopePath: rootOf(a),
    target: { type: "site", id, label: "News post" },
    changes: extra.map((c) => ({
      field: c.field,
      before: null,
      after: c.after,
      class: "public" as const,
    })),
    idempotencyKey: `${key}:${action}`,
  });
}

// --- editor endpoints ------------------------------------------------------------------------

/** `GET /marketing/site/v2/news` */
export const listSiteNews = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/marketing/site/v2/news" },
  async (): Promise<SiteNewsListWire> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      const { rows, locale } = await inTenant(a, async (em) => ({
        rows: await em.execute<Row[]>(
          `SELECT ${COLUMNS} FROM site_news_posts WHERE tenant_id = ?::uuid
            ORDER BY updated_at DESC LIMIT ?`,
          [tid(em), SITE_NEWS_LIMITS.posts],
        ),
        locale: await siteLocale(em),
      }));
      return {
        posts: await wires(a.tenantID, rows, locale),
        defaultLocale: locale,
        timeZone: await timeZoneOf(a.tenantID),
      };
    }),
);

/** `GET /marketing/site/v2/news/:id` */
export const siteNewsPost = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/marketing/site/v2/news/:id" },
  async ({ id }: { id: string }): Promise<SiteNewsPostWire> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      const { row, locale } = await inTenant(a, async (em) => ({
        row: await readRow(em, id),
        locale: await siteLocale(em),
      }));
      return (await wires(a.tenantID, [row], locale))[0]!;
    }),
);

interface NewsCreateRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  post: SiteNewsPostInput;
}

/** `POST /marketing/site/v2/news` — a new draft. */
export const createSiteNews = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/marketing/site/v2/news" },
  async (req: NewsCreateRequest): Promise<SiteNewsPostWire> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      await hit(sendLimits, NEWS_WRITE, a.tenantID);
      const locale = await inTenant(a, siteLocale);
      const post = clean(req.post);
      await checkInput(a, post, locale);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createSiteNews",
          key: req.idempotencyKey,
        },
        async () => {
          const row = await inTenant(a, async (em) => {
            const [n] = await em.execute<{ n: number }[]>(
              `SELECT count(*)::int AS n FROM site_news_posts WHERE tenant_id = ?::uuid`,
              [tid(em)],
            );
            if ((n?.n ?? 0) >= SITE_NEWS_LIMITS.posts)
              throw coded.failedPrecondition(
                "marketing_site_not_allowed_now",
                `A website keeps up to ${SITE_NEWS_LIMITS.posts} posts — delete an old one first`,
              );
            const id = newId();
            const user = fromPublicId("user", a.userID);
            const [r] = await em.execute<Row[]>(
              `INSERT INTO site_news_posts (tenant_id, id, slug, status, title, topic, body, cover,
                 images, author, links, created_by, updated_by)
               VALUES (?::uuid, ?, ?, 'draft', ?::jsonb, ?, ?::jsonb, ?::jsonb, ?::jsonb, ?::jsonb,
                 ?::jsonb, ?, ?)
               RETURNING ${COLUMNS}`,
              [
                tid(em),
                id,
                await freeSlug(em, post.title, locale, id),
                json(post.title),
                post.topic,
                json(post.body),
                post.cover ? json(post.cover) : null,
                json(post.images),
                post.author ? json(post.author) : null,
                json(post.links),
                user,
                user,
              ],
            );
            return r!;
          });
          await audit(a, "site.news_created", row.id, req.idempotencyKey);
          return (await wires(a.tenantID, [row], locale))[0]!;
        },
      );
    }),
);

interface NewsSaveRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  /** The version the editor holds (the save guard). */
  version: number;
  post: SiteNewsPostInput;
}

/**
 * `PUT /marketing/site/v2/news/:id` — save. A draft's address follows its title until it is first
 * published; a live post's words change on the site at once (the editor saves those on a button,
 * never while someone types). Not audited per save (the editor autosaves drafts); create,
 * publish, schedule, unpublish and delete are.
 */
export const saveSiteNews = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/marketing/site/v2/news/:id" },
  async (req: NewsSaveRequest): Promise<SiteNewsPostWire> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      await hit(sendLimits, NEWS_WRITE, a.tenantID);
      const locale = await inTenant(a, siteLocale);
      const post = clean(req.post);
      await checkInput(a, post, locale);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveSiteNews",
          key: req.idempotencyKey,
        },
        async () => {
          const row = await inTenant(a, async (em) => {
            const prev = await readRow(em, req.id);
            if (prev.version !== req.version) throw changed();
            // A live post's words must still be complete (the site shows them at once).
            if (prev.status !== "draft") {
              const missing = siteNewsProblems(post, { complete: true, defaultLocale: locale });
              if (missing.length) throw problem(missing);
            }
            const slug = prev.published_at
              ? prev.slug
              : await freeSlug(em, post.title, locale, prev.id);
            const [r] = await em.execute<Row[]>(
              `UPDATE site_news_posts SET slug = ?, title = ?::jsonb, topic = ?, body = ?::jsonb,
                 cover = ?::jsonb, images = ?::jsonb, author = ?::jsonb, links = ?::jsonb,
                 version = version + 1, updated_by = ?, updated_at = now()
               WHERE tenant_id = ?::uuid AND id = ? AND version = ?
               RETURNING ${COLUMNS}`,
              [
                slug,
                json(post.title),
                post.topic,
                json(post.body),
                post.cover ? json(post.cover) : null,
                json(post.images),
                post.author ? json(post.author) : null,
                json(post.links),
                fromPublicId("user", a.userID),
                tid(em),
                req.id,
                req.version,
              ],
            );
            if (!r) throw changed();
            return r;
          });
          if (row.status !== "draft") await purgeSiteCache(a.tenantID);
          return (await wires(a.tenantID, [row], locale))[0]!;
        },
      );
    }),
);

interface PublishRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  version: number;
  /** When it goes live (ISO, in the future, within a year); absent or null = now. */
  at?: string | null;
}

/** `POST /marketing/site/v2/news/:id/publish` — publish now or at `at`. */
export const publishSiteNews = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/site/v2/news/:id/publish",
  },
  async (req: PublishRequest): Promise<SiteNewsPostWire> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      await hit(sendLimits, NEWS_WRITE, a.tenantID);
      const now = Date.now();
      let at: Date | null = null;
      if (req.at !== undefined && req.at !== null) {
        const t = Date.parse(req.at);
        if (!Number.isFinite(t) || t <= now + 60_000)
          throw problem(["at: choose a time in the future"]);
        if (t > now + SITE_NEWS_LIMITS.scheduleDays * DAY_MS)
          throw problem([`at: within ${SITE_NEWS_LIMITS.scheduleDays} days`]);
        at = new Date(t);
      }
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "publishSiteNews",
          key: req.idempotencyKey,
        },
        async () => {
          const { row, locale } = await inTenant(a, async (em) => {
            const siteLang = await siteLocale(em);
            const prev = await readRow(em, req.id);
            if (prev.version !== req.version) throw changed();
            const missing = siteNewsProblems(inputOf(prev), {
              complete: true,
              defaultLocale: siteLang,
            });
            const blocked = consentProblems(prev, await consentsOfPosts(a.tenantID, [prev]));
            if (missing.length || blocked.length) throw problem([...missing, ...blocked]);
            if (
              at &&
              siteNewsLive({ status: prev.status, publishAt: iso(prev.publish_at) }, new Date())
            )
              throw coded.failedPrecondition(
                "marketing_site_not_allowed_now",
                "This post is already on the website",
              );
            const slug = prev.published_at
              ? prev.slug
              : await freeSlug(em, prev.title, siteLang, prev.id);
            const [r] = await em.execute<Row[]>(
              at
                ? `UPDATE site_news_posts SET status = 'scheduled', slug = ?, publish_at = ?,
                     published_at = ?::timestamptz, version = version + 1,
                     updated_by = ?, updated_at = now()
                   WHERE tenant_id = ?::uuid AND id = ? AND version = ?
                   RETURNING ${COLUMNS}`
                : `UPDATE site_news_posts SET status = 'published', slug = ?, publish_at = NULL,
                     published_at = CASE WHEN status = 'published' OR
                       (status = 'scheduled' AND publish_at <= now()) THEN published_at
                       ELSE COALESCE(?::timestamptz, now()) END,
                     version = version + 1, updated_by = ?, updated_at = now()
                   WHERE tenant_id = ?::uuid AND id = ? AND version = ?
                   RETURNING ${COLUMNS}`,
              [
                slug,
                ...(at ? [at, at] : [prev.status === "draft" ? prev.published_at : null]),
                fromPublicId("user", a.userID),
                tid(em),
                req.id,
                req.version,
              ],
            );
            if (!r) throw changed();
            return { row: r, locale: siteLang };
          });
          await audit(
            a,
            at ? "site.news_scheduled" : "site.news_published",
            row.id,
            req.idempotencyKey,
            at ? [{ field: "publishAt", after: at.toISOString() }] : [],
          );
          await purgeSiteCache(a.tenantID);
          return (await wires(a.tenantID, [row], locale))[0]!;
        },
      );
    }),
);

interface VersionedRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  version: number;
}

/** `POST /marketing/site/v2/news/:id/unpublish` — off the site at once; kept as a draft. */
export const unpublishSiteNews = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/site/v2/news/:id/unpublish",
  },
  async (req: VersionedRequest): Promise<SiteNewsPostWire> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      await hit(sendLimits, NEWS_WRITE, a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "unpublishSiteNews",
          key: req.idempotencyKey,
        },
        async () => {
          const { row, locale } = await inTenant(a, async (em) => {
            const prev = await readRow(em, req.id);
            if (prev.version !== req.version) throw changed();
            const [r] = await em.execute<Row[]>(
              `UPDATE site_news_posts SET status = 'draft', publish_at = NULL,
                 published_at = CASE WHEN status = 'scheduled' AND publish_at > now()
                   THEN NULL ELSE published_at END,
                 version = version + 1, updated_by = ?, updated_at = now()
               WHERE tenant_id = ?::uuid AND id = ? AND version = ?
               RETURNING ${COLUMNS}`,
              [fromPublicId("user", a.userID), tid(em), req.id, req.version],
            );
            if (!r) throw changed();
            return { row: r, locale: await siteLocale(em) };
          });
          await audit(a, "site.news_unpublished", row.id, req.idempotencyKey);
          await purgeSiteCache(a.tenantID);
          return (await wires(a.tenantID, [row], locale))[0]!;
        },
      );
    }),
);

interface DeleteRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
}

/** `DELETE /marketing/site/v2/news/:id` */
export const deleteSiteNews = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "DELETE",
    path: "/marketing/site/v2/news/:id",
  },
  async (req: DeleteRequest): Promise<{ deleted: boolean }> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      await hit(sendLimits, NEWS_WRITE, a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "deleteSiteNews",
          key: req.idempotencyKey,
        },
        async () => {
          const was = await inTenant(a, async (em) => {
            const prev = await readRow(em, req.id);
            await em.execute(`DELETE FROM site_news_posts WHERE tenant_id = ?::uuid AND id = ?`, [
              tid(em),
              req.id,
            ]);
            return prev.status;
          });
          await audit(a, "site.news_deleted", req.id, req.idempotencyKey);
          if (was !== "draft") await purgeSiteCache(a.tenantID);
          return { deleted: true };
        },
      );
    }),
);

// --- the public side -------------------------------------------------------------------------

/** The academy a host resolves to with a live redesigned site, and its data salt; else null. */
export async function liveAcademy(
  host: string,
  access?: string,
): Promise<{ tenantId: string; salt: string | null; timeZone: string } | null> {
  const { academy } = await tenancy.academyProfile({ siteHost: host });
  if (!academy) return null;
  // Not live for this visitor (coming soon, maintenance, password without access): no news.
  if (!(await siteOpenTo(academy.id, access))) return null;
  const row = await withTenant(await getOrm(), { tenantID: academy.id }, async (em) => {
    const [r] = await em.execute<
      (Parameters<typeof liveDocument>[0] & { data_salt: string | null })[]
    >(
      `SELECT published, published_at, published_renderer, classic_published, data_salt
         FROM site_documents WHERE tenant_id = ?::uuid`,
      [tid(em)],
    );
    return r ?? null;
  });
  if (!row?.published || !liveDocument(row, true)?.v2) return null;
  const { academy: profile } = await tenancy.academyProfile({ tenantId: academy.id });
  return { tenantId: academy.id, salt: row.data_salt, timeZone: profile?.timezone ?? "UTC" };
}

/**
 * The pictures of these posts as a document the site picture lookup reads (one gallery of them):
 * the same decision as every other website picture (registered, scanned, sized, and for a
 * picture of athletes every tagged athlete consenting now). Fails closed.
 */
async function pictureLookup(tenantId: string, rows: readonly Row[]): Promise<NewsImageLookup> {
  const items = rows.flatMap((r) => [
    ...(r.cover ? [r.cover] : []),
    ...(Array.isArray(r.images) ? r.images : []),
  ]);
  if (!items.length) return () => null;
  const doc = {
    schema: 2,
    defaultLocale: "en",
    locales: ["en"],
    design: { preset: "bold", mode: "system" },
    announcement: null,
    header: { links: [], button: null },
    footer: { links: [] },
    pages: [
      {
        id: "news",
        path: "/news",
        title: {},
        sections: [{ id: "news", kind: "gallery", items }],
      },
    ],
    seo: {},
  } as unknown as SiteDocumentV2;
  const lookup = await siteImageLookup(tenantId, doc);
  return (image) => lookup(image);
}

/** The post's author as the public sees them, or null (no author, or not shown now). */
async function publicAuthor(
  tenantId: string,
  salt: string | null,
  author: SiteNewsAuthor | null,
): Promise<PublicNewsAuthor | null> {
  if (!author) return null;
  const [coach] = await coachesLive(
    tenantId,
    [
      {
        ref: author.ref,
        label: (author.label ?? {}) as Record<string, string>,
        description: author.role as Record<string, string> | undefined,
      },
    ],
    salt ?? undefined,
  );
  if (!coach) return null;
  // The server's Verified coach mark (site-marks.ts), by the author's key; none = none drawn.
  const verified = await coachVerified(tenantId, author.ref, coach.key);
  return {
    name: coach.label,
    role: coach.description,
    photo: coach.photo,
    key: coach.key,
    ...(verified ? { verified: true as const } : {}),
  };
}

/**
 * `GET /sites/news?host=&topic=&limit=&offset=` — PUBLIC on purpose: the academy's own news.
 * `not_found` (the same for every miss) for an unknown host or a site that is not live on the
 * redesigned renderer. Rate-limited per IP and per academy.
 */
export const publicNewsList = api(
  { expose: true, auth: false, method: "GET", path: "/sites/news", sensitive: true },
  async (req: {
    host: Query<"host">;
    topic?: Query<"topic">;
    limit?: Query<"limit">;
    offset?: Query<"offset">;
    /** A password-mode site's visitor access value (site-visibility.ts). */
    siteAccess?: Header<"X-Site-Access">;
  }): Promise<PublicNewsList> =>
    guard(async () => {
      await hitIp(sendLimits, NEWS_IP);
      const host = (req.host ?? "").slice(0, 253);
      const live = host ? await liveAcademy(host, req.siteAccess?.slice(0, 80)) : null;
      if (!live) throw coded.notFound("marketing_site_not_found", "site not found");
      await hit(sendLimits, NEWS_TENANT, live.tenantId);
      const limit = Math.min(
        Math.max(Number.parseInt(req.limit ?? "", 10) || SITE_NEWS_LIMITS.page + 1, 1),
        SITE_NEWS_LIMITS.list,
      );
      const offset = Math.min(Math.max(Number.parseInt(req.offset ?? "", 10) || 0, 0), 10_000);
      const all = await livePosts(live.tenantId);
      const topic = req.topic && isSiteNewsTopic(req.topic) ? req.topic : null;
      const matching = topic ? all.filter((r) => r.topic === topic) : all;
      const page = matching.slice(offset, offset + limit);
      const lookup = await pictureLookup(live.tenantId, page);
      const first = offset === 0 ? page[0] : undefined;
      return {
        posts: page.flatMap((r) => publicNewsSummary({ ...inputOf(r), ...meta(r) }, lookup) ?? []),
        total: matching.length,
        topics: newsTopicCounts(all.map((r) => r.topic)),
        timeZone: live.timeZone,
        featuredAuthor: first ? await publicAuthor(live.tenantId, live.salt, first.author) : null,
      };
    }),
);

const meta = (r: Row) => ({ slug: r.slug, publishedAt: iso(r.published_at) });

/**
 * `GET /sites/news/post?host=&slug=` — PUBLIC on purpose: one live post and up to three others
 * to keep reading (the newest of the same topic first, then the newest). The same `not_found`
 * for every miss (unknown host, no such live post).
 */
export const publicNewsPostBySlug = api(
  { expose: true, auth: false, method: "GET", path: "/sites/news/post", sensitive: true },
  async (req: {
    host: Query<"host">;
    slug: Query<"slug">;
    /** A password-mode site's visitor access value (site-visibility.ts). */
    siteAccess?: Header<"X-Site-Access">;
  }): Promise<PublicNewsPostWire> =>
    guard(async () => {
      await hitIp(sendLimits, NEWS_IP);
      const host = (req.host ?? "").slice(0, 253);
      const slug = (req.slug ?? "").slice(0, SITE_NEWS_LIMITS.slug);
      const live =
        host && NEWS_SLUG.test(slug) ? await liveAcademy(host, req.siteAccess?.slice(0, 80)) : null;
      if (!live) throw coded.notFound("marketing_site_not_found", "site not found");
      await hit(sendLimits, NEWS_TENANT, live.tenantId);
      const all = await livePosts(live.tenantId);
      const row = all.find((r) => r.slug === slug);
      if (!row) throw coded.notFound("marketing_site_not_found", "site not found");
      const others = all.filter((r) => r.id !== row.id);
      const more = [
        ...others.filter((r) => r.topic === row.topic),
        ...others.filter((r) => r.topic !== row.topic),
      ].slice(0, 3);
      const lookup = await pictureLookup(live.tenantId, [row, ...more]);
      const post = publicNewsPost(
        { ...inputOf(row), ...meta(row) },
        lookup,
        await publicAuthor(live.tenantId, live.salt, row.author),
      );
      if (!post) throw coded.notFound("marketing_site_not_found", "site not found");
      return {
        post,
        more: more.flatMap((r) => publicNewsSummary({ ...inputOf(r), ...meta(r) }, lookup) ?? []),
        timeZone: live.timeZone,
      };
    }),
);
