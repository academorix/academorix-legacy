import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

import {
  SITE_IMAGE_MAX_ATHLETES,
  SITE_IMAGE_PURGE_DAYS,
  isShareImagePicture,
  isSiteImageKey,
  isSiteImageWidth,
  safePublicSiteView,
  shareImageAsPicture,
  siteImageAthleteConsent,
  siteImageDeclarationProblems,
  siteImageDeclarations,
  siteImagesOf,
  siteImageVisible,
  siteShareImageKeys,
  strictestDeclaration,
  upgradeSite,
  type SiteDocument,
  type SiteDocumentV2,
  type SiteImageDeclaration,
  type SiteImageLookup,
  type SiteImagePeople,
} from "@academorix/domain";
import { fromPublicId, tryFromPublicId, withTenant, pgArrayLiteral } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";
import { error, warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { config, files, people, safety, tenancy } from "~encore/clients";

import { athleteUpdated, type AthleteUpdatedV1 } from "../../../../../people/src/infra/topics";
import {
  consentChanged,
  type ConsentChangedV1,
} from "../../../../../../care/safety/src/infra/topics";
import { requirePermission } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { consume, refusedRaw, writeRateLimited } from "#lib/rate-limit";
import { authAs } from "#lib/synthetic-auth";
import {
  recordAudit,
  recordSystemAudit,
  rootPathOf,
} from "../../marketing/functions/audit-publish.function";
import { idempotencyStore, sendLimits } from "../../../infra/cache";
import { knownTenants } from "../../campaigns/services/campaigns.service";
import { getOrm } from "../../../database/orm";
import { inTenant, me, rootOf, type Caller } from "../../campaigns/services/shared.service";
import { liveDocument } from "../functions/site-live-document.function";
import { coachPhotoUrl } from "../services/site-coaches.service";
import { liveNewsImages, newsImageDeclarations } from "../services/site-news-pictures.service";
import { purgeSiteCache } from "../services/site-purge.service";
import {
  siteAccessOf,
  siteAudienceFor,
  type SiteAudience,
} from "../services/site-visibility-gate.service";
import { tid } from "../../campaigns/services/tenant-sql.service";

/*
 * Pictures on an academy website (sites revamp, content contract §2 and §6). The bytes live in
 * platform/files (purpose `site_image`: JPEG / PNG / WebP up to 10 MB, scan-gated, EXIF-free
 * widths 192 / 480 / 750 / 960 / 1600, owner = the academy's site); this file keeps which pictures the site
 * has (`site_images`), who is in each, and whether it may be public now.
 *
 *   POST  /marketing/site/v2/images            an editor registers an uploaded picture for the draft
 *   PATCH /marketing/site/v2/images/:key       … changes who is in it
 *   GET   /marketing/site/v2/images            … lists the site's pictures (state, size, removal)
 *   GET   /marketing/site/v2/images/:key/url   … a short-lived link to one width (editor thumbnails)
 *   GET   /sites/image?host=&key=&w=           PUBLIC: 302 to a short-lived signed URL of one width
 *
 * The photo rule (community's public-channel rule, CD-22): a picture of athletes is public only
 * while EVERY tagged athlete has people's photo answer AND an explicit Consent Centre Photo yes
 * AND an explicit Consent Centre Marketing yes (the Marketing text is the one that names the
 * academy's website); an explicit no in any of them wins, no decision is no, an untagged picture
 * of athletes is never public. Answers are read from people (`athleteFacts`) and safety
 * (`mediaConsents`), the reads community makes, and kept for an hour per athlete
 * (`site_image_consents`, written only if no newer answer is there: a read that began before a
 * withdrawal never replaces it); `safety.consent-changed` and
 * `people.athlete-updated` hide a picture at once (the page stops drawing it), and a withdrawal the owners
 * confirm deletes it at once (files and all). A copy the sites Worker or a visitor's browser already
 * holds can still show for up to 5 minutes (`/sites/image` answers `private, max-age=60`; the Worker's
 * public cache is 300 s): that window is the honest bound, and the consent text states it. Pictures
 * no document uses (the draft, the published one, news posts, a publish still waiting in
 * `site_publish_schedules`) are deleted 30 days later (hourly sweep).
 *
 * Tenant from the session (editor) or from the host (public), never from the request. Audit
 * carries keys and counts only: never alt text, never an athlete id.
 */

/** platform/files owner id of every website picture (files are tenant-scoped by RLS). */
export const SITE_IMAGE_OWNER = "site";

const PURPOSE = "site_image";

/** Per visitor IP: a page draws up to ~20 pictures and the Worker caches them for 5 minutes. */
export const IMAGE_IP = { bucket: "site-image-ip", max: 1800, windowMs: 600_000 };
/** Per academy, like /sites/data's academy budget. */
export const IMAGE_TENANT = { bucket: "site-image-tenant", max: 30_000, windowMs: 600_000 };

/** How long a read consent answer is trusted before people and safety are asked again. */
export const CONSENT_TTL_MS = 60 * 60 * 1000;

const DAY_MS = 24 * 60 * 60 * 1000;

const system = (tenantId: string) => ({
  authData: authAs({ tenantID: tenantId, name: "Website" }),
});

/** An opaque per-site key: `img_` + 16 URL-safe characters. */
const newKey = (): string => `img_${randomBytes(12).toString("base64url")}`;

// --- rows ------------------------------------------------------------------------------------

interface ImageRow {
  key: string;
  file_id: string;
  people: SiteImagePeople;
  athletes: string[];
  width: number | null;
  height: number | null;
  unused_since: Date | null;
  purged_at: Date | null;
  purge_reason: "unused" | "withdrawn" | null;
}

const COLUMNS =
  "key, file_id, people, athletes, width, height, unused_since, purged_at, purge_reason";

async function rowsByKey(em: EntityManager, keys: readonly string[]): Promise<ImageRow[]> {
  const ok = keys.filter(isSiteImageKey);
  if (!ok.length) return [];
  return em.execute<ImageRow[]>(
    `SELECT ${COLUMNS} FROM site_images WHERE tenant_id = ?::uuid AND key = ANY(?::text[])`,
    [tid(em), pgArrayLiteral(ok)],
  );
}

const declarationOf = (r: Pick<ImageRow, "people" | "athletes">): SiteImageDeclaration => ({
  people: r.people,
  athletes: [...(r.athletes ?? [])],
});

// --- consent ---------------------------------------------------------------------------------

/** What the owners say of one athlete now (`unknown`: people does not list them). */
export interface AthleteAnswer {
  allowed: boolean;
  /** The Consent Centre's latest Photo or Marketing answer is an explicit no. */
  centreNo: boolean;
  archived: boolean;
  unknown: boolean;
}

/**
 * The photo rule for these athletes, read afresh from people and safety (the reads community's
 * backfill makes), as the website (no member). Pure over the two answers; exported for tests.
 */
export function answersFrom(
  ids: readonly string[],
  athletes: readonly { athleteId: string; photoConsent: boolean; status: string }[],
  decisions: readonly { athleteId: string; kind: string; granted: boolean; at: string }[],
): Map<string, AthleteAnswer> {
  const facts = new Map(athletes.map((a) => [a.athleteId, a]));
  // The latest Photo and Marketing decision per athlete (safety answers the latest already; keep the newest).
  const latest = (kind: string) => {
    const m = new Map<string, { granted: boolean; at: string }>();
    for (const d of decisions) {
      if (d.kind !== kind) continue;
      const cur = m.get(d.athleteId);
      if (!cur || cur.at < d.at) m.set(d.athleteId, { granted: d.granted, at: d.at });
    }
    return m;
  };
  const photo = latest("photo");
  const marketing = latest("marketing");
  const out = new Map<string, AthleteAnswer>();
  for (const id of ids) {
    const f = facts.get(id);
    const centre = photo.get(id);
    const market = marketing.get(id);
    out.set(id, {
      // A child on the PUBLIC website needs Marketing yes on top of Photo yes (community's
      // `communityMarketingConsent`): no decision is no.
      allowed:
        siteImageAthleteConsent(
          f
            ? {
                photoConsent: f.photoConsent,
                status: f.status,
                consentCentrePhoto: centre ? centre.granted : null,
              }
            : null,
        ) && market?.granted === true,
      centreNo: centre?.granted === false || market?.granted === false,
      archived: f?.status === "archived",
      unknown: !f,
    });
  }
  return out;
}

/** people.athleteFacts answers at most this many athletes (services/academorix/people/src/modules/athletes/actions/internal.action.ts). */
export const ATHLETE_LIST_CAP = 5000;

/** Answers read from a list that stopped at its cap: someone missing from it is not known to be gone. */
const cappedAnswers = new WeakSet<Map<string, AthleteAnswer>>();

/**
 * Only an explicit no deletes a picture for good: the Consent Centre's latest Photo or Marketing
 * answer is no, or the athlete is archived. An athlete people does not list (the list stops at its cap), or one who is
 * merely not allowed (never consented, one guardian refusing), is hidden and the picture is kept.
 */
export const isWithdrawal = (a: AthleteAnswer): boolean => a.centreNo || a.archived;

/** Ask people and safety now. */
async function readAnswers(
  tenantId: string,
  ids: readonly string[],
): Promise<Map<string, AthleteAnswer>> {
  if (!ids.length) return new Map();
  const [{ athletes }, { decisions }] = await Promise.all([
    people.athleteFacts(system(tenantId)),
    safety.mediaConsents(system(tenantId)),
  ]);
  const answers = answersFrom(ids, athletes, decisions);
  if (athletes.length >= ATHLETE_LIST_CAP) cappedAnswers.add(answers);
  return answers;
}

/**
 * Keep these answers, each stamped with `at` (the moment its read began, or the withdrawal's own
 * time). An answer never replaces a NEWER one: a read that started before a withdrawal and
 * finished after it finds the row already stamped later and leaves it (compare-and-set on
 * `checked_at`). Returns what stands for each athlete afterwards (the winning row), so callers
 * act on that and not on their own possibly stale read.
 */
async function storeAnswers(
  em: EntityManager,
  answers: ReadonlyMap<string, { allowed: boolean }>,
  at: Date,
): Promise<Map<string, boolean>> {
  const t = tid(em);
  const standing = new Map<string, boolean>();
  for (const [id, a] of answers) {
    const [won] = await em.execute<{ allowed: boolean }[]>(
      `INSERT INTO site_image_consents (tenant_id, athlete_id, allowed, checked_at)
       VALUES (?::uuid, ?, ?, ?)
       ON CONFLICT (tenant_id, athlete_id)
       DO UPDATE SET allowed = EXCLUDED.allowed, checked_at = EXCLUDED.checked_at
        WHERE site_image_consents.checked_at <= EXCLUDED.checked_at
       RETURNING allowed`,
      [t, id, a.allowed, at],
    );
    if (won) {
      standing.set(id, won.allowed === true);
      continue;
    }
    const [newer] = await em.execute<{ allowed: boolean }[]>(
      `SELECT allowed FROM site_image_consents WHERE tenant_id = ?::uuid AND athlete_id = ?`,
      [t, id],
    );
    standing.set(id, newer?.allowed === true);
  }
  return standing;
}

/**
 * Whether each athlete may be shown now: the kept answer while it is under an hour old, else a
 * fresh read (stored). A failed read answers no for the athletes it could not settle.
 */
export async function consentsFor(
  tenantId: string,
  ids: readonly string[],
): Promise<Map<string, boolean>> {
  const wanted = [...new Set(ids)].filter((id) => tryFromPublicId("athlete", id));
  const out = new Map<string, boolean>();
  if (!wanted.length) return out;
  const orm = await getOrm();
  const kept = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute<{ athlete_id: string; allowed: boolean; checked_at: Date }[]>(
      `SELECT athlete_id, allowed, checked_at FROM site_image_consents
        WHERE tenant_id = ?::uuid AND athlete_id = ANY(?::text[])`,
      [tid(em), pgArrayLiteral(wanted)],
    ),
  );
  const fresh = Date.now() - CONSENT_TTL_MS;
  for (const k of kept)
    if (new Date(k.checked_at).getTime() > fresh) out.set(k.athlete_id, k.allowed);
  const stale = wanted.filter((id) => !out.has(id));
  if (stale.length) {
    try {
      const at = new Date();
      const answers = await readAnswers(tenantId, stale);
      const standing = await withTenant(orm, { tenantID: tenantId }, (em) =>
        storeAnswers(em, answers, at),
      );
      // What stands, not what this read saw: a withdrawal that landed meanwhile wins.
      for (const [id, a] of answers) out.set(id, a.allowed && standing.get(id) === true);
    } catch (e) {
      warn("site images: consent read failed; pictures of these athletes stay hidden", {
        athletes: stale.length,
        error: e instanceof Error ? e.message : "unknown",
      });
    }
  }
  for (const id of wanted) if (!out.has(id)) out.set(id, false);
  return out;
}

// --- files' side: state and size -------------------------------------------------------------

export type SiteImageState = "checking" | "ready" | "failed";

/**
 * The state of rows still without a size, asked from files; a ready file's size (its largest
 * width) is copied onto the row so later reads need not ask again.
 */
async function settleSizes(
  tenantId: string,
  rows: ImageRow[],
): Promise<Map<string, SiteImageState>> {
  const state = new Map<string, SiteImageState>();
  const open: ImageRow[] = [];
  for (const r of rows) {
    if (r.purged_at) state.set(r.key, "failed");
    else if (r.width && r.height) state.set(r.key, "ready");
    else open.push(r);
  }
  if (!open.length) return state;
  const { files: found } = await files.siteImageFiles(
    { ownerId: SITE_IMAGE_OWNER, fileIds: open.map((r) => r.file_id) },
    system(tenantId),
  );
  const byFile = new Map(found.map((f) => [f.fileId, f]));
  const sized: ImageRow[] = [];
  for (const r of open) {
    const f = byFile.get(r.file_id);
    if (!f || f.status === "infected" || f.status === "unscannable") {
      state.set(r.key, "failed");
      continue;
    }
    if (f.status === "clean" && f.width && f.height && f.variants.includes("1600")) {
      r.width = f.width;
      r.height = f.height;
      sized.push(r);
      state.set(r.key, "ready");
    } else state.set(r.key, "checking");
  }
  if (sized.length)
    await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
      for (const r of sized)
        await em.execute(
          `UPDATE site_images SET width = ?, height = ? WHERE tenant_id = ?::uuid AND key = ?`,
          [r.width, r.height, tid(em), r.key],
        );
    });
  return state;
}

// --- the public view's helper ----------------------------------------------------------------

/**
 * The lookup `publicSiteView` / `safePublicSiteView` take (@academorix/domain): for each picture a
 * visitor could see in `doc`, its size when it may be public NOW (registered here, not removed,
 * scanned clean with its widths made, and for a picture of athletes every athlete tagged in the
 * document or at upload consenting), else null so the projection drops it. Built in one pass
 * before projecting; fails closed (no picture) when files or the consent read cannot answer.
 */
export async function siteImageLookup(
  tenantId: string,
  doc: SiteDocumentV2,
): Promise<SiteImageLookup> {
  const pictures = siteImagesOf(doc, { shown: true });
  // The share image (`seo.ogImageKey`) is looked up with the page pictures, so it is public only
  // while it is stored, clean and (checked below) declared as showing nobody.
  const shown = [
    ...pictures,
    ...siteShareImageKeys(doc, { shown: true })
      .filter((k) => !pictures.some((i) => i.key === k))
      .map(shareImageAsPicture),
  ];
  if (!shown.length) return () => null;
  try {
    const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      rowsByKey(
        em,
        shown.map((i) => i.key),
      ),
    );
    const live = rows.filter((r) => !r.purged_at);
    const state = await settleSizes(tenantId, live);
    const docDecl = siteImageDeclarations(doc);
    const decl = new Map(
      live.map((r) => [r.key, strictestDeclaration(declarationOf(r), docDecl.get(r.key))!]),
    );
    const tagged = [...decl.values()].flatMap((d) => (d.people === "athletes" ? d.athletes : []));
    const consent = await consentsFor(tenantId, tagged);
    const byKey = new Map(live.map((r) => [r.key, r]));
    return (image) => {
      const r = byKey.get(image.key);
      if (!r || state.get(r.key) !== "ready" || !r.width || !r.height) return null;
      const d = decl.get(r.key);
      // A share card is shown on other people's platforms: nobody in it, whatever consent says.
      if (isShareImagePicture(image) && d?.people !== "none") return null;
      return siteImageVisible(d, (id) => consent.get(id) === true)
        ? { width: r.width, height: r.height }
        : null;
    };
  } catch (e) {
    warn("site images: lookup failed; the site shows no pictures this time", {
      error: e instanceof Error ? e.message : "unknown",
    });
    return () => null;
  }
}

/**
 * The `img_` keys a document names that this academy never registered (the save check: a draft
 * may only use its own pictures). A removed picture still counts as registered, so a withdrawal
 * never blocks the editor's next save; the public view drops it.
 */
export async function unregisteredSiteImages(
  tenantId: string,
  doc: SiteDocumentV2,
): Promise<string[]> {
  const keys = [...new Set([...siteImagesOf(doc).map((i) => i.key), ...siteShareImageKeys(doc)])];
  if (!keys.length) return [];
  const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    rowsByKey(em, keys),
  );
  const have = new Set(rows.map((r) => r.key));
  return keys.filter((k) => !have.has(k));
}

// --- the share image (`seo.ogImageKey`) --------------------------------------------------------

/** Where a share picture key sits in the document, for the plain reason the editor shows. */
function shareImageSpots(doc: SiteDocumentV2): { key: string; where: string }[] {
  const out: { key: string; where: string }[] = [];
  const at = (where: string, key: unknown) => {
    if (isSiteImageKey(key)) out.push({ key, where });
  };
  at("seo.ogImageKey", doc.seo?.ogImageKey);
  for (const [i, p] of (Array.isArray(doc.pages) ? doc.pages : []).entries())
    at(`pages[${i}].seo.ogImageKey`, p.seo?.ogImageKey);
  return out;
}

/**
 * The publish check for share pictures (pure; exported for tests): each `seo.ogImageKey` must be a
 * picture this academy registered and still holds, and it must show nobody. A share card appears on
 * other people's platforms, so a picture declared as staff or athletes (at upload or anywhere in the
 * document, the strictest counts) is refused with a plain reason. `known` is the registered pictures
 * by key (a removed one has `removed: true`).
 */
export function shareImageProblems(
  doc: SiteDocumentV2,
  known: ReadonlyMap<string, { people: SiteImagePeople; removed: boolean }>,
): string[] {
  const decl = siteImageDeclarations(doc);
  const out: string[] = [];
  for (const { key, where } of shareImageSpots(doc)) {
    const r = known.get(key);
    if (!r || r.removed)
      out.push(`${where}: the share picture is not one of this website's pictures any more`);
    else if (
      strictestDeclaration({ people: r.people, athletes: [] }, decl.get(key))?.people !== "none"
    )
      out.push(`${where}: the share picture must show nobody (no staff, no children)`);
  }
  return out;
}

/** Publish gate for share pictures: refuses with the first problem's plain reason. */
export async function requireShareImagesAllowed(
  doc: SiteDocumentV2,
  em: EntityManager,
): Promise<void> {
  const keys = siteShareImageKeys(doc);
  if (!keys.length) return;
  const rows = await rowsByKey(em, keys);
  const problems = shareImageProblems(
    doc,
    new Map(rows.map((r) => [r.key, { people: r.people, removed: !!r.purged_at }])),
  );
  if (problems.length)
    throw coded.failedPrecondition("marketing_site_not_allowed_now", problems[0]!);
}

// --- editor endpoints ------------------------------------------------------------------------

export interface SiteImageWire {
  key: string;
  people: SiteImagePeople;
  /** The athletes tagged (`ath_…`); staff with `site.content.edit` only, never public. */
  athletes: string[];
  /** The largest width's size once ready; null before. */
  width: number | null;
  height: number | null;
  state: SiteImageState;
  /** Set when the picture was deleted: unused for 30 days, or a family withdrew photo consent. */
  removed: "unused" | "withdrawn" | null;
  /**
   * For a picture of athletes, the photo-consent answers checked at this read ("Checked at save:
   * 2 of 3"): `shown` of the `tagged` athletes may be shown now. The picture stays off the public
   * site until every one may (counts only, never who). Null when no athlete is tagged.
   */
  consent: { shown: number; tagged: number } | null;
}

const wire = (
  r: ImageRow,
  state: SiteImageState | undefined,
  consent: ReadonlyMap<string, boolean> = new Map(),
): SiteImageWire => {
  const athletes = [...(r.athletes ?? [])];
  return {
    key: r.key,
    people: r.people,
    athletes,
    width: r.width ?? null,
    height: r.height ?? null,
    state: r.purged_at ? "failed" : (state ?? "checking"),
    removed: r.purged_at ? (r.purge_reason ?? "unused") : null,
    consent:
      r.people === "athletes" && athletes.length && !r.purged_at
        ? {
            shown: athletes.filter((id) => consent.get(id) === true).length,
            tagged: athletes.length,
          }
        : null,
  };
};

/** The photo-consent answers for every athlete the rows tag (one read; fails closed to "no"). */
const consentOf = (tenantId: string, rows: readonly ImageRow[]) =>
  consentsFor(
    tenantId,
    rows.filter((r) => r.people === "athletes" && !r.purged_at).flatMap((r) => r.athletes ?? []),
  ).catch(() => new Map<string, boolean>());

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

/** Refuses a declaration that is malformed or tags someone outside the academy's roster. */
export async function checkDeclaration(
  tenantId: string,
  d: { people: unknown; athletes?: unknown },
): Promise<SiteImageDeclaration> {
  const problems = siteImageDeclarationProblems(d);
  if (problems.length) throw coded.invalidArgument("marketing_site_invalid_input", problems[0]!);
  const athletes = d.people === "athletes" ? (d.athletes as string[]) : [];
  if (athletes.length) {
    // The roster is people's: an id it does not list (another academy's child, a typo) is refused.
    const answers = await readAnswers(tenantId, athletes);
    if (athletes.some((id) => answers.get(id)?.unknown !== false))
      throw coded.invalidArgument(
        "marketing_site_invalid_input",
        "Tag athletes from your academy's roster",
      );
  }
  return { people: d.people as SiteImagePeople, athletes };
}

interface DeclarationRequest {
  people: SiteImagePeople;
  /** Every athlete in the picture when `people` is "athletes" (at most 40). */
  athletes?: string[];
}

/**
 * Register an uploaded picture for the website (the editor then puts its key in the draft). The
 * file must be the caller's own clean or still-scanning `site_image` upload; it is attached to
 * the site for good. Who is in it is the editor's declaration, audited.
 */
export const registerSiteImage = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/marketing/site/v2/images" },
  async (
    req: { idempotencyKey: Header<"Idempotency-Key">; fileId: string } & DeclarationRequest,
  ): Promise<SiteImageWire> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      if (!tryFromPublicId("file", req.fileId))
        throw coded.notFound("marketing_site_not_found", "picture not found");
      const d = await checkDeclaration(a.tenantID, req);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "registerSiteImage",
          key: req.idempotencyKey,
        },
        async () => {
          // Files checks the uploader, the purpose and the scan; a picture already on the site
          // answers not_found (it belongs to its site for good).
          await files.attachFiles({
            fileIds: [req.fileId],
            ownerId: SITE_IMAGE_OWNER,
            readers: [],
            purposes: [PURPOSE],
          });
          const row = await inTenant(a, async (em) => {
            const [r] = await em.execute<ImageRow[]>(
              `INSERT INTO site_images (tenant_id, key, file_id, people, athletes, created_by, created_at)
               VALUES (?::uuid, ?, ?, ?, ?::text[], ?::uuid, now())
               ON CONFLICT (tenant_id, file_id) DO NOTHING
               RETURNING ${COLUMNS}`,
              [
                tid(em),
                newKey(),
                req.fileId,
                d.people,
                pgArrayLiteral(d.athletes),
                fromPublicId("user", a.userID),
              ],
            );
            if (r) return { row: r, created: true };
            const [existing] = await em.execute<ImageRow[]>(
              `SELECT ${COLUMNS} FROM site_images WHERE tenant_id = ?::uuid AND file_id = ?`,
              [tid(em), req.fileId],
            );
            return { row: existing!, created: false };
          });
          if (row.created)
            await recordAudit(a, a.tenantID, {
              action: "site_image.registered",
              scopePath: rootOf(a),
              target: { type: "site", id: row.row.key, label: "Website picture" },
              changes: [
                { field: "people", after: d.people, class: "public" },
                { field: "athletesTagged", after: d.athletes.length, class: "internal" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
          const state = await settleSizes(a.tenantID, [row.row]);
          return wire(row.row, state.get(row.row.key), await consentOf(a.tenantID, [row.row]));
        },
      );
    }),
);

/** Change who is in a picture (the editor's declaration, audited); the site follows at once. */
export const updateSiteImage = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PATCH",
    path: "/marketing/site/v2/images/:key",
  },
  async (
    req: { idempotencyKey: Header<"Idempotency-Key">; key: string } & DeclarationRequest,
  ): Promise<SiteImageWire> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      if (!isSiteImageKey(req.key) || !req.key.startsWith("img_"))
        throw coded.notFound("marketing_site_not_found", "picture not found");
      const d = await checkDeclaration(a.tenantID, req);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updateSiteImage",
          key: req.idempotencyKey,
        },
        async () => {
          const { before, after } = await inTenant(a, async (em) => {
            const [prev] = await rowsByKey(em, [req.key]);
            if (!prev || prev.purged_at)
              throw coded.notFound("marketing_site_not_found", "picture not found");
            const [r] = await em.execute<ImageRow[]>(
              `UPDATE site_images SET people = ?, athletes = ?::text[], updated_by = ?::uuid,
                 updated_at = now()
               WHERE tenant_id = ?::uuid AND key = ? AND purged_at IS NULL
               RETURNING ${COLUMNS}`,
              [
                d.people,
                pgArrayLiteral(d.athletes),
                fromPublicId("user", a.userID),
                tid(em),
                req.key,
              ],
            );
            return { before: prev, after: r! };
          });
          await recordAudit(a, a.tenantID, {
            action: "site_image.updated",
            scopePath: rootOf(a),
            target: { type: "site", id: req.key, label: "Website picture" },
            changes: [
              { field: "people", before: before.people, after: d.people, class: "public" },
              {
                field: "athletesTagged",
                before: before.athletes.length,
                after: d.athletes.length,
                class: "internal",
              },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          // A picture can become hidden (a new tag without consent): the next render follows.
          await purgeSiteCache(a.tenantID);
          const state = await settleSizes(a.tenantID, [after]);
          return wire(after, state.get(after.key), await consentOf(a.tenantID, [after]));
        },
      );
    }),
);

/**
 * A picture marketing copied itself (a video's or post's picture, site-links.ts): the stored
 * `site_image` file (already owned by the site) gets its row under the editor's declaration, with
 * the link it came from so the same link reuses it. An earlier copy of the same link that is still
 * there is returned instead (its declaration updated to this one, audited like a PATCH).
 */
export async function registerCopiedImage(
  a: Caller,
  o: {
    fileId: string | null;
    source: string;
    declaration: SiteImageDeclaration;
    idempotencyKey: string;
  },
): Promise<SiteImageWire> {
  const d = o.declaration;
  const row = await inTenant(a, async (em) => {
    const [prev] = await em.execute<ImageRow[]>(
      `SELECT ${COLUMNS} FROM site_images
        WHERE tenant_id = ?::uuid AND source = ? AND purged_at IS NULL
        ORDER BY created_at DESC LIMIT 1`,
      [tid(em), o.source],
    );
    if (prev) {
      const [r] = await em.execute<ImageRow[]>(
        `UPDATE site_images SET people = ?, athletes = ?::text[], updated_by = ?::uuid,
           updated_at = now()
         WHERE tenant_id = ?::uuid AND key = ? RETURNING ${COLUMNS}`,
        [d.people, pgArrayLiteral(d.athletes), fromPublicId("user", a.userID), tid(em), prev.key],
      );
      return { row: r!, created: false };
    }
    if (!o.fileId) return null;
    const [r] = await em.execute<ImageRow[]>(
      `INSERT INTO site_images (tenant_id, key, file_id, people, athletes, created_by, created_at, source)
       VALUES (?::uuid, ?, ?, ?, ?::text[], ?::uuid, now(), ?)
       RETURNING ${COLUMNS}`,
      [
        tid(em),
        newKey(),
        o.fileId,
        d.people,
        pgArrayLiteral(d.athletes),
        fromPublicId("user", a.userID),
        o.source,
      ],
    );
    return { row: r!, created: true };
  });
  if (!row)
    throw coded.failedPrecondition(
      "marketing_site_not_allowed_now",
      "We couldn't copy the picture from that link",
    );
  await recordAudit(a, a.tenantID, {
    action: row.created ? "site_image.registered" : "site_image.updated",
    scopePath: rootOf(a),
    target: { type: "site", id: row.row.key, label: "Website picture" },
    changes: [
      { field: "people", after: d.people, class: "public" },
      { field: "athletesTagged", after: d.athletes.length, class: "internal" },
      { field: "copiedFromLink", after: true, class: "public" },
    ],
    idempotencyKey: o.idempotencyKey,
  });
  if (!row.created) await purgeSiteCache(a.tenantID);
  const state = await settleSizes(a.tenantID, [row.row]);
  return wire(row.row, state.get(row.row.key), await consentOf(a.tenantID, [row.row]));
}

/** An earlier copy of this link that is still on the site, or null (no fetch needed then). */
export async function copiedImageOf(a: Caller, source: string): Promise<string | null> {
  const [r] = await inTenant(a, (em) =>
    em.execute<{ key: string }[]>(
      `SELECT key FROM site_images WHERE tenant_id = ?::uuid AND source = ? AND purged_at IS NULL
        ORDER BY created_at DESC LIMIT 1`,
      [tid(em), source],
    ),
  );
  return r?.key ?? null;
}

/** The site's pictures, newest first (removed ones too, so the editor can say why). */
export const listSiteImages = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/marketing/site/v2/images" },
  async (): Promise<{ images: SiteImageWire[] }> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      const rows = await inTenant(a, (em) =>
        em.execute<ImageRow[]>(
          `SELECT ${COLUMNS} FROM site_images WHERE tenant_id = ?::uuid
            ORDER BY created_at DESC LIMIT 500`,
          [tid(em)],
        ),
      );
      const [state, consent] = await Promise.all([
        settleSizes(a.tenantID, rows),
        consentOf(a.tenantID, rows),
      ]);
      return { images: rows.map((r) => wire(r, state.get(r.key), consent)) };
    }),
);

/**
 * A 5-minute link to one width of a picture, for the editor's own thumbnails (members with
 * `site.content.edit`; no consent rule: the academy's staff see their own uploads).
 */
export const siteImagePreviewUrl = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/marketing/site/v2/images/:key/url",
  },
  async (req: { key: string; w?: Query<"w"> }): Promise<{ url: string; expiresAt: string }> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      const w = Number(req.w ?? 480);
      if (!isSiteImageKey(req.key) || !isSiteImageWidth(w))
        throw coded.notFound("marketing_site_not_found", "picture not found");
      const [row] = await inTenant(a, (em) => rowsByKey(em, [req.key]));
      if (!row || row.purged_at)
        throw coded.notFound("marketing_site_not_found", "picture not found");
      return files.ownedFileUrl(
        { fileId: row.file_id, ownerId: SITE_IMAGE_OWNER, purpose: PURPOSE, variant: String(w) },
        system(a.tenantID),
      );
    }),
);

// --- the public path -------------------------------------------------------------------------

/** The header that tells the sites Worker the picture is public (it may cache it at the CDN). */
export const AUDIENCE_HEADER = "X-Site-Image-Audience";

/**
 * A redirect for a password-mode site's unlocked visitor says `audience: "private"`: the answer is
 * theirs, so no shared cache may keep it (a live site's picture omits it and stays cacheable).
 */
export type ServeResult =
  | { status: "redirect"; url: string; audience?: "private" }
  | { status: "not_found" };

const NOT_FOUND: ServeResult = { status: "not_found" };

/**
 * The live site of the academy a host resolves to, as `/sites/resolve` projects it for the v2
 * renderer, or null. `shown` is the set of picture keys that projection would show: the same
 * renderer gate (`liveDocument`: a classic site live means no v2 picture is served) and the same
 * safety re-check (`safePublicSiteView`: a page or section that fails today's rules is dropped,
 * and its pictures with it), so this path is never wider than the public document. `doc` is the
 * whole published document, kept only for who is in each picture (the strictest declaration).
 */
async function publishedFor(
  host: string,
  access: string | null,
): Promise<{
  tenantId: string;
  doc: SiteDocumentV2;
  shown: Set<string>;
  salt: string | null;
  audience: SiteAudience;
} | null> {
  const { academy } = await tenancy.academyProfile({ siteHost: host });
  if (!academy) return null;
  // The site's visibility first (site-visibility-gate.ts), as for a page: closed to this visitor
  // (coming soon, maintenance, password without a valid access value) is the same miss.
  const audience = await siteAudienceFor(academy.id, access);
  if (!audience) return null;
  const [row] = await withTenant(await getOrm(), { tenantID: academy.id }, (em) =>
    em.execute<(Parameters<typeof liveDocument>[0] & { data_salt: string | null })[]>(
      `SELECT published, published_at, published_renderer, classic_published, data_salt
         FROM site_documents WHERE tenant_id = ?::uuid`,
      [tid(em)],
    ),
  );
  if (!row?.published || !liveDocument(row, true)?.v2) return null;
  const doc = upgradeSite(row.published);
  return { tenantId: academy.id, doc, shown: shownImageKeys(doc), salt: row.data_salt, audience };
}

/**
 * The keys of the pictures the public projection would show (pure; exported for tests): the
 * projection asks its lookup for exactly those, so a lookup that admits all of them names them.
 */
export function shownImageKeys(doc: SiteDocumentV2): Set<string> {
  const keys = new Set<string>();
  safePublicSiteView(doc, (image) => {
    keys.add(image.key);
    return { width: 1, height: 1 };
  });
  return keys;
}

/**
 * What `GET /sites/image` answers (exported for tests): a signed URL of the asked width, or the
 * same `not_found` for every miss — a malformed key or width, an unknown host, a site not live
 * or live on the classic renderer, a picture the visitor cannot see on it (hidden page or
 * section, a part the safety re-check drops, not on the site at all), a
 * picture removed, not scanned clean, its widths not made, or failing the photo rule now. A site
 * whose visibility keeps it from this visitor (`q.access`, their access value) is a miss too.
 * `budget` counts the academy's allowance once the host resolved (false: over it).
 */
export async function serveSiteImage(
  q: { host: string; key: string; w: string; access?: string | null },
  budget: (tenantId: string) => Promise<boolean> = async () => true,
): Promise<ServeResult | { status: "limited" }> {
  const host = q.host.slice(0, 253);
  const w = Number(q.w);
  if (!host || !isSiteImageKey(q.key) || !/^[1-9]\d{2,3}$/.test(q.w) || !isSiteImageWidth(w))
    return NOT_FOUND;
  const live = await publishedFor(host, q.access?.slice(0, 80) ?? null);
  if (!live) return NOT_FOUND;
  if (!(await budget(live.tenantId))) return { status: "limited" };
  const found = (url: string): ServeResult =>
    live.audience === "private"
      ? { status: "redirect", url, audience: "private" }
      : { status: "redirect", url };
  // A coach's official photo (`stf_…`, content contract §4): re-decided from the live published
  // document and the published version's data salt on every request (site-coaches.ts: a shown
  // coach of a visible section, their own yes, an approved photo now); null is a miss.
  if (q.key.startsWith("stf_")) {
    if (!live.salt) return NOT_FOUND;
    const url = await coachPhotoUrl({
      tenantId: live.tenantId,
      doc: live.doc,
      salt: live.salt,
      key: q.key,
      width: w,
    }).catch(() => null);
    return url ? found(url) : NOT_FOUND;
  }
  if (!q.key.startsWith("img_")) return NOT_FOUND;
  // A live news post's picture (site-news.ts) is served like one of the document, under the
  // strictest declaration any of them makes.
  const news = await liveNewsImages(live.tenantId);
  if (!live.shown.has(q.key) && !news.has(q.key)) return NOT_FOUND;
  const [row] = await withTenant(await getOrm(), { tenantID: live.tenantId }, (em) =>
    rowsByKey(em, [q.key]),
  );
  if (!row || row.purged_at) return NOT_FOUND;
  const d = strictestDeclaration(
    strictestDeclaration(declarationOf(row), siteImageDeclarations(live.doc).get(q.key)),
    news.get(q.key),
  );
  const tagged = d?.people === "athletes" ? d.athletes : [];
  if (tagged.length > SITE_IMAGE_MAX_ATHLETES) return NOT_FOUND;
  const consent = await consentsFor(live.tenantId, tagged);
  if (!siteImageVisible(d, (id) => consent.get(id) === true)) return NOT_FOUND;
  try {
    const signed = await files.ownedFileUrl(
      { fileId: row.file_id, ownerId: SITE_IMAGE_OWNER, purpose: PURPOSE, variant: String(w) },
      system(live.tenantId),
    );
    return found(signed.url);
  } catch {
    // Not clean yet, widths not made, or gone: the same answer as any miss.
    return NOT_FOUND;
  }
}

function writeNotFound(res: ServerResponse): void {
  res.statusCode = 404;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify({ code: "not_found", message: "image not found", details: null }));
}

/**
 * `GET /sites/image?host=&key=&w=` — PUBLIC on purpose: a picture the academy put on its live
 * website. 302 to a signed URL of the EXIF-free width that lives a few minutes, `Cache-Control:
 * private, max-age=60`, and `X-Site-Image-Audience: public` (the sites Worker may cache it) for a
 * live site. A password-mode site's picture is served only with the visitor's access value
 * (`X-Site-Access`, forwarded by the Worker's `/~img` route), as `private, no-store` and with no
 * audience header (never cached for anyone else); without it, the same 404 as any miss.
 * Rate-limited per IP and per academy, like /sites/data; never sets or reads a cookie.
 */
export const siteImage = api.raw(
  { expose: true, auth: false, method: "GET", path: "/sites/image", sensitive: true },
  async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader("Referrer-Policy", "no-referrer");
    try {
      if (req.method !== "GET" && req.method !== "HEAD") return writeNotFound(res);
      if (await refusedRaw(sendLimits, IMAGE_IP, req.headers, res)) return;
      const u = new URL(req.url ?? "/", "http://api.invalid");
      let retryAfter = 0;
      const r = await serveSiteImage(
        {
          host: u.searchParams.get("host") ?? "",
          key: u.searchParams.get("key") ?? "",
          w: u.searchParams.get("w") ?? "",
          access: siteAccessOf(req.headers["x-site-access"]),
        },
        async (tenantId) => {
          const d = await consume(sendLimits, IMAGE_TENANT, tenantId);
          retryAfter = d.retryAfter;
          return d.allowed;
        },
      );
      if (r.status === "limited") return writeRateLimited(res, retryAfter);
      if (r.status !== "redirect") return writeNotFound(res);
      res.writeHead(
        302,
        r.audience === "private"
          ? { Location: r.url, "Cache-Control": "private, no-store" }
          : {
              Location: r.url,
              "Cache-Control": "private, max-age=60",
              [AUDIENCE_HEADER]: "public",
            },
      );
      res.end();
    } catch (e) {
      error("site images: serving failed", { error: e instanceof Error ? e.message : "unknown" });
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader("Cache-Control", "no-store");
      }
      res.end();
    }
  },
);

// --- removal: withdrawals at once, unused pictures after 30 days ------------------------------

/**
 * Delete these pictures: their files (every width) leave the bucket, the rows are marked removed
 * so the key answers not_found everywhere, the site's cache is dropped, and one system audit
 * entry says how many and why (keys only).
 */
export async function removeSiteImages(
  tenantId: string,
  keys: readonly string[],
  reason: "unused" | "withdrawn",
): Promise<number> {
  if (!keys.length) return 0;
  const orm = await getOrm();
  const { rows, scope } = await withTenant(orm, { tenantID: tenantId }, async (em) => ({
    rows: (await rowsByKey(em, keys)).filter((r) => !r.purged_at),
    scope: await rootPathOf(em),
  }));
  if (!rows.length) return 0;
  await files.removeOwnedFiles(
    { ownerId: SITE_IMAGE_OWNER, purpose: PURPOSE, fileIds: rows.map((r) => r.file_id) },
    system(tenantId),
  );
  await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute(
      `UPDATE site_images SET purged_at = now(), purge_reason = ?
        WHERE tenant_id = ?::uuid AND key = ANY(?::text[]) AND purged_at IS NULL`,
      [reason, tid(em), pgArrayLiteral(rows.map((r) => r.key))],
    ),
  );
  await recordSystemAudit(
    tenantId,
    {
      action: "site_image.removed",
      target: { type: "site", id: "website", label: "Website pictures" },
      changes: [
        { field: "pictures", after: rows.length, class: "internal" },
        { field: "reason", after: reason, class: "internal" },
      ],
      dedupeKey: `site-image-removed:${reason}:${rows
        .map((r) => r.key)
        .sort()
        .join(",")}`,
    },
    scope,
  );
  await purgeSiteCache(tenantId);
  return rows.length;
}

/**
 * The draft and published documents' pictures, by key, with every declaration they make; the
 * academy's news posts count as documents too (site-news.ts), drafts included, and so does the
 * snapshot a waiting publish keeps (`site_publish_schedules`, up to 90 days ahead: it goes live
 * as it was when set, whatever the draft says by then), and one cancelled but still able to come
 * back (its time has not passed).
 */
async function documentDeclarations(em: EntityManager): Promise<Map<string, SiteImageDeclaration>> {
  const [row] = await em.execute<
    {
      draft: SiteDocument | SiteDocumentV2 | null;
      published: SiteDocument | SiteDocumentV2 | null;
    }[]
  >(`SELECT draft, published FROM site_documents WHERE tenant_id = ?::uuid`, [tid(em)]);
  const waiting = await em.execute<{ document: SiteDocument | SiteDocumentV2 | null }[]>(
    `SELECT document FROM site_publish_schedules
      WHERE tenant_id = ?::uuid
        AND (status = 'scheduled' OR (status = 'cancelled' AND run_at > now()))`,
    [tid(em)],
  );
  const out = new Map<string, SiteImageDeclaration>();
  for (const d of [row?.draft, row?.published, ...waiting.map((w) => w.document)])
    for (const [k, v] of siteImageDeclarations(d ?? null))
      out.set(k, strictestDeclaration(out.get(k), v)!);
  for (const [k, v] of await newsImageDeclarations(em))
    out.set(k, strictestDeclaration(out.get(k), v)!);
  // A boost's advert picture is a use too (ACA-1521): kept from the 30-day purge while the boost can
  // still run. It declares nobody (the upload's declaration stands), so it never narrows or widens.
  const boosts = await em.execute<{ key: string | null }[]>(
    `SELECT DISTINCT meta->>'imageKey' AS key FROM boosts
      WHERE tenant_id = ?::uuid AND state IN ('draft', 'submitted', 'launching', 'active', 'paused')
        AND meta->>'imageKey' IS NOT NULL`,
    [tid(em)],
  );
  const none: SiteImageDeclaration = { people: "none", athletes: [] };
  for (const b of boosts)
    if (b.key && isSiteImageKey(b.key))
      out.set(b.key, strictestDeclaration(out.get(b.key), none) ?? none);
  return out;
}

// --- Boost's advert pictures (ACA-1521) --------------------------------------------------------

/** One picture of the media as Boost reads it (inside `withTenant`). */
export interface BoostPictureRow {
  key: string;
  /** platform/files id of its bytes (backend only, never on a wire). */
  fileId: string;
  /** The strictest declaration of its upload and every document that uses it. */
  declaration: SiteImageDeclaration;
  width: number | null;
  height: number | null;
}

/**
 * The academy's ready pictures, newest first, each with who is in it (the strictest declaration),
 * for Boost's picture step (inside `withTenant`). Removed pictures and ones still being checked
 * are left out: neither can go in an advert.
 */
export async function boostPictureRows(em: EntityManager, limit = 60): Promise<BoostPictureRow[]> {
  const rows = await em.execute<ImageRow[]>(
    `SELECT ${COLUMNS} FROM site_images
      WHERE tenant_id = ?::uuid AND purged_at IS NULL AND left(key, 4) = 'img_'
        AND width IS NOT NULL AND height IS NOT NULL
      ORDER BY created_at DESC LIMIT ?`,
    [tid(em), limit],
  );
  if (!rows.length) return [];
  const docs = await documentDeclarations(em);
  return rows.map((r) => ({
    key: r.key,
    fileId: r.file_id,
    declaration: strictestDeclaration(declarationOf(r), docs.get(r.key)) ?? declarationOf(r),
    width: r.width ?? null,
    height: r.height ?? null,
  }));
}

/** One picture for Boost, or null when it is not in the media or was removed (inside `withTenant`). */
export async function boostPictureRow(
  em: EntityManager,
  key: string,
): Promise<BoostPictureRow | null> {
  if (!isSiteImageKey(key) || !key.startsWith("img_")) return null;
  const [r] = await rowsByKey(em, [key]);
  if (!r || r.purged_at) return null;
  const docs = await documentDeclarations(em);
  return {
    key: r.key,
    fileId: r.file_id,
    declaration: strictestDeclaration(declarationOf(r), docs.get(r.key)) ?? declarationOf(r),
    width: r.width ?? null,
    height: r.height ?? null,
  };
}

/** Short-lived signed links to one width of several pictures at once (Boost's thumbnails), by key. */
export async function boostPictureLinks(
  tenantId: string,
  rows: readonly Pick<BoostPictureRow, "key" | "fileId">[],
  width: number,
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!rows.length || !isSiteImageWidth(width)) return out;
  const { urls } = await files.ownedFileUrls(
    {
      items: rows.map((r) => ({ fileId: r.fileId, ownerId: SITE_IMAGE_OWNER })),
      purpose: PURPOSE,
      variant: String(width),
    },
    system(tenantId),
  );
  const keyOf = new Map(rows.map((r) => [r.fileId, r.key]));
  for (const u of urls) {
    const key = keyOf.get(u.fileId);
    if (key) out.set(key, u.url);
  }
  return out;
}

/**
 * A short-lived signed link to one width of a picture (the EXIF-free derived copy), for Boost's
 * thumbnails and for Meta to copy the advert's picture. Null when the picture is gone.
 */
export async function boostPictureLink(
  tenantId: string,
  key: string,
  width: number,
): Promise<{ url: string; expiresAt: string } | null> {
  if (!isSiteImageKey(key) || !key.startsWith("img_") || !isSiteImageWidth(width)) return null;
  const [row] = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    rowsByKey(em, [key]),
  );
  if (!row || row.purged_at) return null;
  return files.ownedFileUrl(
    { fileId: row.file_id, ownerId: SITE_IMAGE_OWNER, purpose: PURPOSE, variant: String(width) },
    system(tenantId),
  );
}

/** The live pictures that tag this athlete, at upload or in either document. */
export async function picturesOf(tenantId: string, athleteId: string): Promise<string[]> {
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const rows = await em.execute<ImageRow[]>(
      `SELECT ${COLUMNS} FROM site_images WHERE tenant_id = ?::uuid AND purged_at IS NULL`,
      [tid(em)],
    );
    if (!rows.length) return [];
    const docs = await documentDeclarations(em);
    return rows
      .filter(
        (r) =>
          r.athletes.includes(athleteId) || (docs.get(r.key)?.athletes ?? []).includes(athleteId),
      )
      .map((r) => r.key);
  });
}

/** Whether the site keeps any answer for, or any picture of, this athlete (cheap pre-check). */
async function concerns(tenantId: string, athleteId: string): Promise<boolean> {
  const [r] = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<{ n: number }[]>(
      `SELECT (SELECT count(*) FROM site_images WHERE tenant_id = ?::uuid AND purged_at IS NULL)
            + (SELECT count(*) FROM site_image_consents WHERE tenant_id = ?::uuid AND athlete_id = ?)
              AS n`,
      [tid(em), tid(em), athleteId],
    ),
  );
  return Number(r?.n ?? 0) > 0;
}

/**
 * One athlete's answer may have changed (an event, or the hourly re-read). The picture is hidden
 * at once (the kept answer is set to no) and the owners are asked again: a withdrawal they
 * confirm — the Consent Centre's latest Photo answer is no, the athlete is archived, or an athlete
 * who was allowed is no longer — deletes every picture tagging them at once. A plain "not yet"
 * (never consented) only hides. A failed read leaves the picture hidden; the sweep settles it.
 */
export async function recheckAthlete(
  tenantId: string,
  athleteId: string,
  hint: "withdrawn" | "granted",
): Promise<{ removed: number }> {
  if (!tryFromPublicId("athlete", athleteId)) return { removed: 0 };
  if (!(await concerns(tenantId, athleteId))) return { removed: 0 };
  const orm = await getOrm();
  const [kept] = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute<{ allowed: boolean }[]>(
      `SELECT allowed FROM site_image_consents WHERE tenant_id = ?::uuid AND athlete_id = ?`,
      [tid(em), athleteId],
    ),
  );
  const wasAllowed = kept?.allowed === true;
  if (hint === "withdrawn") {
    const at = new Date();
    await withTenant(orm, { tenantID: tenantId }, (em) =>
      storeAnswers(em, new Map([[athleteId, { allowed: false }]]), at),
    );
    await purgeSiteCache(tenantId);
  }
  let answer: AthleteAnswer | undefined;
  const readAt = new Date();
  try {
    answer = (await readAnswers(tenantId, [athleteId])).get(athleteId);
  } catch (e) {
    warn("site images: consent re-read failed; the picture stays hidden until the sweep", {
      error: e instanceof Error ? e.message : "unknown",
    });
    if (hint === "granted")
      // Forget the kept answer: the next view asks again.
      await withTenant(orm, { tenantID: tenantId }, (em) =>
        em.execute(`DELETE FROM site_image_consents WHERE tenant_id = ?::uuid AND athlete_id = ?`, [
          tid(em),
          athleteId,
        ]),
      );
    return { removed: 0 };
  }
  if (!answer) return { removed: 0 };
  const standing = await withTenant(orm, { tenantID: tenantId }, (em) =>
    storeAnswers(em, new Map([[athleteId, answer]]), readAt),
  );
  if (answer.allowed && standing.get(athleteId) !== false) {
    if (hint === "granted") await purgeSiteCache(tenantId);
    return { removed: 0 };
  }
  // A plain "not allowed" (including a drop from "allowed": `wasAllowed`) only hides: deleting is
  // for an explicit no, and a failed delete is retried by the hourly pass while that no stands.
  void wasAllowed;
  if (!isWithdrawal(answer)) return { removed: 0 };
  return {
    removed: await removeSiteImages(tenantId, await picturesOf(tenantId, athleteId), "withdrawn"),
  };
}

/**
 * `safety.consent-changed`: a Consent Centre Photo or Marketing answer (the two the public website
 * rule reads; other kinds change nothing here).
 */
export async function onSiteConsentChanged(msg: ConsentChangedV1): Promise<{ removed: number }> {
  if (msg.version !== 1 || (msg.kind !== "photo" && msg.kind !== "marketing"))
    return { removed: 0 };
  return recheckAthlete(msg.tenantId, msg.athleteId, msg.granted ? "granted" : "withdrawn");
}

/** `people.athlete-updated`: people's photo answer or the athlete's status. */
export async function onSiteAthleteUpdated(msg: AthleteUpdatedV1): Promise<{ removed: number }> {
  if (msg.version !== 1) return { removed: 0 };
  const shown = msg.photoConsent && msg.status !== "archived";
  return recheckAthlete(msg.tenantId, msg.athleteId, shown ? "granted" : "withdrawn");
}

export const _siteImageConsent = new Subscription(consentChanged, "marketing-site-image-consent", {
  handler: async (m) => {
    await onSiteConsentChanged(m);
  },
});

export const _siteImageAthletes = new Subscription(
  athleteUpdated,
  "marketing-site-image-athletes",
  {
    handler: async (m) => {
      await onSiteAthleteUpdated(m);
    },
  },
);

/**
 * One academy's hourly pass: (1) every tagged athlete's answer is read afresh (a lost event is
 * caught here; a confirmed withdrawal deletes the pictures), (2) a picture neither document uses
 * starts its 30 days, one used again stops them, and one unused for 30 days is deleted.
 */
export async function sweepSiteImages(
  tenantId: string,
  now = new Date(),
): Promise<{ withdrawn: number; unused: number }> {
  const orm = await getOrm();
  const { rows, docs } = await withTenant(orm, { tenantID: tenantId }, async (em) => ({
    rows: await em.execute<ImageRow[]>(
      `SELECT ${COLUMNS} FROM site_images WHERE tenant_id = ?::uuid AND purged_at IS NULL`,
      [tid(em)],
    ),
    docs: await documentDeclarations(em),
  }));
  if (!rows.length) return { withdrawn: 0, unused: 0 };
  // (1) consent
  const declOf = (r: ImageRow) => strictestDeclaration(declarationOf(r), docs.get(r.key))!;
  const tagged = [...new Set(rows.flatMap((r) => declOf(r).athletes))];
  const gone = new Set<string>();
  if (tagged.length) {
    const at = new Date();
    const answers = await readAnswers(tenantId, tagged);
    const standing = await withTenant(orm, { tenantID: tenantId }, (em) =>
      storeAnswers(em, answers, at),
    );
    // The list people answered stopped at its cap: nobody is deleted on this pass (hidden stays hidden).
    if (cappedAnswers.has(answers))
      warn("site images: the athlete list is at its cap; no picture is deleted on this pass");
    else
      for (const [id, a] of answers)
        if (!a.allowed && isWithdrawal(a) && standing.get(id) === false) gone.add(id);
  }
  const withdrawnKeys = rows
    .filter((r) => declOf(r).athletes.some((id) => gone.has(id)))
    .map((r) => r.key);
  const withdrawn = await removeSiteImages(tenantId, withdrawnKeys, "withdrawn");
  // (2) unused
  const left = rows.filter((r) => !withdrawnKeys.includes(r.key));
  const used = left.filter((r) => docs.has(r.key)).map((r) => r.key);
  const unusedNow = left.filter((r) => !docs.has(r.key) && !r.unused_since).map((r) => r.key);
  const cutoff = now.getTime() - SITE_IMAGE_PURGE_DAYS * DAY_MS;
  const expired = left
    .filter(
      (r) => !docs.has(r.key) && r.unused_since && new Date(r.unused_since).getTime() <= cutoff,
    )
    .map((r) => r.key);
  await withTenant(orm, { tenantID: tenantId }, async (em) => {
    if (used.length)
      await em.execute(
        `UPDATE site_images SET unused_since = NULL
          WHERE tenant_id = ?::uuid AND key = ANY(?::text[]) AND unused_since IS NOT NULL`,
        [tid(em), pgArrayLiteral(used)],
      );
    if (unusedNow.length)
      await em.execute(
        `UPDATE site_images SET unused_since = ?
          WHERE tenant_id = ?::uuid AND key = ANY(?::text[]) AND unused_since IS NULL`,
        [now, tid(em), pgArrayLiteral(unusedNow)],
      );
  });
  const unused = await removeSiteImages(tenantId, expired, "unused");
  return { withdrawn, unused };
}

/** Internal: the hourly pass over every academy this service knows (also makes missing widths). */
export const runSiteImageSweep = api(
  { expose: false, method: "POST", path: "/internal/marketing/site-images/sweep" },
  async (): Promise<{ tenants: number; removed: number }> => {
    const out = { tenants: 0, removed: 0 };
    for (const tenantId of await knownTenants())
      try {
        const r = await sweepSiteImages(tenantId);
        out.tenants++;
        out.removed += r.withdrawn + r.unused;
        // Pictures made before a width existed (750, 192) get the missing widths, a few per hour.
        await files.rederiveSiteImages(system(tenantId)).catch((e: unknown) =>
          error("site images: missing widths not made for an academy", {
            tenant: tenantId,
            error: e instanceof Error ? e.message : "unknown",
          }),
        );
      } catch (e) {
        error("site images: sweep failed for an academy", {
          tenant: tenantId,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    return out;
  },
);
