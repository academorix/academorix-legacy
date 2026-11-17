// Academorix file contract:
// Purpose: content pages, part of this unit.
// Boundary: what content-pages declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { fromPublicId, toPublicId, withGlobal } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";
import { error as logError, warn as logWarn } from "encore.dev/log";
import { support } from "~encore/clients";

import { coded, guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import {
  operatorToRead,
  operatorToWrite,
  reasonOf,
} from "./src/modules/site_control/services/operator-authority.service";
import { idempotencyStore } from "./cache";
import {
  addContentChange,
  contentTrail,
} from "./src/modules/content/services/content-authority.service";
import { contentError, contentGuard } from "./src/modules/content/errors/content.error";
import {
  asDate,
  loadFull,
  loadGroups,
  loadSchedules,
  loadTargets,
  localizedPath,
  lastEditors,
  previewOrigin,
  rowOf,
  type ScheduleRow,
} from "./src/modules/content/services/content-load.service";
import {
  actionOf,
  baseId,
  canPublish,
  changeSummary,
  countsOf,
  draftId,
  factsOf,
  idsOf,
  isDocType,
  isLocale,
  LOCALES,
  pageKey,
  publishChecks,
  sectionChanges,
  sectionLabel,
  sectionSource,
  type ContentDoc,
  type ContentSection,
  type PageGroup,
} from "./src/modules/content/functions/content-rule.function";
import { contentStore } from "./src/modules/content/services/content-source.service";
import type {
  ContentMutation,
  ContentStore,
} from "./src/modules/content/services/content-store.service";
import type {
  ContentLocale,
  LocaleStatus,
  PageKind,
  PageLanguages,
  PageLanguagesPaths,
  WebsitePageDetail,
  WebsitePageRow,
  WebsitePageVersion,
  WebsitePagesList,
  WebsitePublishPreview,
  WebsitePublishResult,
  WebsiteScheduleResult,
  WebsiteSectionRow,
} from "./content-wire";
import { getOrm } from "./orm";

/*
 * Pages (Ops > Website > Pages and the page detail). The words and pictures stay in the content engine
 * (Sanity); Ops lists the pages with their languages, shows the sections and history, publishes a page's
 * draft (with the summary and the checks), restores a version as a new draft, and schedules a publish.
 *
 *   Reads      every operator.
 *   Writes     capability `website`; publish, restore and schedule need a fresh second factor; restore
 *              needs a reason (10-500), publish and schedule take an optional one. Drafts are written in
 *              the editor, never here.
 *   Audit      `website_changes` (subject `page`) + the operator trail: the address, the languages and the
 *              action. Never words, never a section's text.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

const PAGE_LIMIT = 50;

/** A `text[]` column as the driver hands it back: a list, or Postgres's own `{a,b}` text. */
const asList = (v: string[] | string): string[] =>
  Array.isArray(v)
    ? v
    : v
        .replace(/^\{|\}$/g, "")
        .split(",")
        .filter(Boolean);

const parseLocales = (v: string | undefined): ContentLocale[] =>
  (v ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(isLocale);

// --- list ----------------------------------------------------------------------------------------

export const websitePages = api(
  { expose: true, auth: true, method: "GET", path: "/website/operator/pages" },
  async (req: {
    /** Title or address contains. */
    q?: Query<string>;
    /** A page kind: landing, product, sport, trust... */
    type?: Query<string>;
    /** en, ar or ru: pages where that language is not live (missing or a draft), or narrowed by `languageStatus`. */
    language?: Query<string>;
    languageStatus?: Query<string>;
    /** changes, missing_language, scheduled, draft, published. */
    status?: Query<string>;
    /** Name or id of who edited last. */
    editedBy?: Query<string>;
    limit?: Query<number>;
    cursor?: Query<string>;
  }): Promise<WebsitePagesList> =>
    contentGuard(async () => {
      const o = await operatorToRead();
      const store = contentStore();
      const [groups, schedules] = await Promise.all([loadGroups(store), loadSchedules()]);
      const counts = countsOf(groups, new Set(schedules.keys()));
      const editors = await lastEditors(store, groups);
      const rows = groups.map((g) => {
        const k = pageKey(g.type, g.slug);
        return { g, row: rowOf(g, schedules.get(k), editors.get(k)) };
      });
      const q = (req.q ?? "").trim().toLowerCase();
      const by = (req.editedBy ?? "").trim().toLowerCase();
      const lang = isLocale(req.language) ? req.language : null;
      const langStatus = (["published", "draft", "missing"] as const).find(
        (s) => s === req.languageStatus,
      );
      const status = req.status ?? "";
      const filtered = rows.filter(({ g, row }) => {
        if (q && !row.title.toLowerCase().includes(q) && !row.address.toLowerCase().includes(q))
          return false;
        if (req.type && row.kind !== req.type) return false;
        if (lang) {
          const st: LocaleStatus = row.languages[lang];
          if (langStatus ? st !== langStatus : st === "published") return false;
        }
        if (by) {
          const a = row.lastEditedBy;
          if (!a || !`${a.name ?? ""} ${a.id}`.toLowerCase().includes(by)) return false;
        }
        const f = factsOf(g);
        if (status === "changes" && !f.changesWaiting) return false;
        if (status === "missing_language" && f.missing.length === 0) return false;
        if (status === "scheduled" && !row.scheduledFor) return false;
        if (status === "draft" && !(f.neverPublished && g.docs.en.draft)) return false;
        if (status === "published" && (f.drafts.length > 0 || f.neverPublished)) return false;
        return true;
      });
      const limit = Math.min(Math.max(Math.trunc(req.limit ?? PAGE_LIMIT), 1), 200);
      const offset = Math.max(Number.parseInt(req.cursor ?? "0", 10) || 0, 0);
      const page = filtered.slice(offset, offset + limit);
      const kinds = [...new Set(rows.map((r) => r.row.kind))].sort() as PageKind[];
      return {
        pages: page.map((r) => r.row),
        total: filtered.length,
        counts,
        types: kinds,
        next: offset + limit < filtered.length ? String(offset + limit) : null,
        canEdit: o.canEdit,
        source: store.mode,
        previewOrigin: previewOrigin(),
      };
    }),
);

// --- detail --------------------------------------------------------------------------------------

async function groupOf(store: ContentStore, type: string, slug: string): Promise<PageGroup> {
  if (!isDocType(type))
    throw contentError.invalid("type must be page, sport, solution, resource or legal");
  const g = (await loadGroups(store)).find((x) => x.type === type && x.slug === slug);
  if (!g) throw coded.notFound("website_not_found", "no page with that address");
  return g;
}

type Full = Awaited<ReturnType<typeof loadFull>>;

/** The section of locale `l` that stands for `s` (same key, else same position and kind). */
function counterpart(
  doc: ContentDoc | null,
  s: ContentSection,
  index: number,
): ContentSection | null {
  if (!doc) return null;
  const secs = doc.sections ?? [];
  return (
    secs.find((x) => x._key === s._key) ?? (secs[index]?._type === s._type ? secs[index]! : null)
  );
}

function sectionRows(full: Full): WebsiteSectionRow[] {
  const eff = (l: ContentLocale) => full[l].draft ?? full[l].published;
  const base = LOCALES.map(eff).find(Boolean);
  const secs = base?.sections ?? [];
  const enChanges = new Map(
    sectionChanges(full.en.published, full.en.draft).map((c) => [c.key, c.change]),
  );
  const touched = new Map<ContentLocale, Set<string>>();
  for (const l of LOCALES)
    touched.set(l, new Set(sectionChanges(full[l].published, full[l].draft).map((c) => c.key)));
  return secs.map((s, i) => {
    const languages = {} as PageLanguages;
    const draftLocales: ContentLocale[] = [];
    for (const l of LOCALES) {
      const doc = eff(l);
      const here = counterpart(doc, s, i);
      let st: LocaleStatus;
      if (!doc || !here) st = "missing";
      else if (touched.get(l)!.has(here._key)) st = "draft";
      else st = "published";
      languages[l] = st;
      if (st === "draft") draftLocales.push(l);
    }
    return {
      index: i + 1,
      key: s._key,
      type: s._type,
      label: sectionLabel(s),
      languages,
      change: enChanges.get(s._key) ?? "none",
      draftLocales,
      source: sectionSource(s._type),
    };
  });
}

async function publishPreview(
  store: ContentStore,
  g: PageGroup,
  full: Full,
  want: readonly ContentLocale[],
): Promise<WebsitePublishPreview> {
  const targets = await loadTargets(await loadGroups(store));
  const withDraft = LOCALES.filter(
    (l) => !!full[l].draft && (want.length === 0 || want.includes(l)),
  );
  const drafts = withDraft.map((l) => ({
    locale: l,
    draft: full[l].draft!,
    published: full[l].published,
  }));
  const standing = LOCALES.flatMap((l) => {
    const doc = withDraft.includes(l) ? full[l].draft : full[l].published;
    return doc ? [{ locale: l, doc }] : [];
  });
  const checks = publishChecks({ drafts, standing, targets });
  return {
    docType: g.type,
    slug: g.slug,
    locales: withDraft,
    changes: drafts.flatMap((d) => changeSummary(d.locale, d.published, d.draft)),
    checks,
    canPublish: canPublish(checks, withDraft.length),
    unchanged: LOCALES.filter((l) => !withDraft.includes(l)),
  };
}

async function historyOf(store: ContentStore, g: PageGroup): Promise<WebsitePageVersion[]> {
  const byBase = new Map<string, ContentLocale>();
  for (const l of LOCALES) {
    const d = g.docs[l].published ?? g.docs[l].draft;
    if (d) byBase.set(baseId(d._id), l);
  }
  const txs = await store.transactions(idsOf(g), 100);
  const entries: WebsitePageVersion[] = [];
  for (const tx of txs)
    for (const [base, locale] of byBase) {
      const a = actionOf(tx, base);
      if (a.action === "other") continue;
      entries.push({
        revision: tx.id,
        locale,
        action: a.action,
        fields: a.fields,
        at: tx.at,
        by: tx.author ? { id: tx.author, name: null } : null,
        version: null,
        restorable: a.action === "published",
      });
    }
  // Version numbers: oldest published first, per language.
  for (const l of LOCALES) {
    const pubs = entries
      .filter((e) => e.locale === l && e.action === "published")
      .sort((a, b) => a.at.localeCompare(b.at));
    pubs.forEach((e, i) => (e.version = i + 1));
  }
  const names = await store.userNames([
    ...new Set(entries.map((e) => e.by?.id).filter((x): x is string => !!x)),
  ]);
  for (const e of entries) if (e.by) e.by = { id: e.by.id, name: names[e.by.id] ?? null };
  return entries.sort((a, b) => b.at.localeCompare(a.at));
}

export const websitePage = api(
  { expose: true, auth: true, method: "GET", path: "/website/operator/pages/:docType/:slug" },
  async (req: { docType: string; slug: string }): Promise<WebsitePageDetail> =>
    contentGuard(async () => {
      const o = await operatorToRead();
      const store = contentStore();
      const g = await groupOf(store, req.docType, req.slug);
      const [full, schedules, editors, history] = await Promise.all([
        loadFull(store, g),
        loadSchedules(),
        lastEditors(store, [g]),
        historyOf(store, g).catch(() => [] as WebsitePageVersion[]),
      ]);
      const k = pageKey(g.type, g.slug);
      const row = rowOf(g, schedules.get(k), editors.get(k));
      return {
        page: row,
        sections: sectionRows(full),
        history,
        publish: await publishPreview(store, g, full, []),
        visitorsSeeEnglish: row.missingLocales.filter((l) => l !== "en"),
        previewOrigin: previewOrigin(),
        previewPaths: Object.fromEntries(
          LOCALES.map((l) => [l, localizedPath(g.address, l)]),
        ) as PageLanguagesPaths,
        canEdit: o.canEdit,
        source: store.mode,
      };
    }),
);

export const websitePagePublishPreview = api(
  {
    expose: true,
    auth: true,
    method: "GET",
    path: "/website/operator/pages/:docType/:slug/publish-preview",
  },
  async (req: {
    docType: string;
    slug: string;
    locales?: Query<string>;
  }): Promise<WebsitePublishPreview> =>
    contentGuard(async () => {
      await operatorToRead();
      const store = contentStore();
      const g = await groupOf(store, req.docType, req.slug);
      return publishPreview(store, g, await loadFull(store, g), parseLocales(req.locales));
    }),
);

// --- publish -------------------------------------------------------------------------------------

/** The page as a row, read again after a write. */
async function rowNow(store: ContentStore, type: string, slug: string): Promise<WebsitePageRow> {
  const [g, schedules] = await Promise.all([groupOf(store, type, slug), loadSchedules()]);
  return rowOf(g, schedules.get(pageKey(g.type, g.slug)), undefined);
}

export interface PublishArgs {
  type: string;
  slug: string;
  locales: readonly ContentLocale[];
  userId: string;
  reason: string | null;
  /** `publish` by hand, `scheduled_publish` by the cron. */
  action: string;
}

/**
 * Publishes the drafts of a page: each language's draft becomes the live document and the draft is
 * removed, in one transaction at the content engine; the history row is written FIRST and committed on its
 * own, so a page can never be live without a history row. If the engine then refuses, a compensating
 * `publish_failed` row (append-only history, so a new row, never an edit) says the earlier one did not
 * happen. Refuses (`blocked`) with the checks that fail, and (`state`) when there is nothing to publish.
 */
export async function publishPage(
  store: ContentStore,
  a: PublishArgs,
): Promise<{
  published: ContentLocale[];
  changes: WebsitePublishResult["changes"];
  address: string;
}> {
  const g = await groupOf(store, a.type, a.slug);
  const full = await loadFull(store, g);
  const preview = await publishPreview(store, g, full, a.locales);
  if (preview.locales.length === 0)
    throw contentError.state("there are no changes waiting on this page");
  if (!preview.canPublish) {
    const reasons = preview.checks
      .filter((c) => c.blocking && !c.ok)
      .flatMap((c) => c.problems.map((p) => `${p.code}:${p.subject}`));
    throw contentError.blocked(`cannot publish: ${reasons.slice(0, 8).join(", ")}`);
  }
  const mutations: ContentMutation[] = [];
  for (const l of preview.locales) {
    const draft = full[l].draft!;
    mutations.push({ createOrReplace: { ...draft, _id: baseId(draft._id) } });
    mutations.push({ delete: { id: draftId(draft._id) } });
  }
  const change = {
    subject: "page" as const,
    key: g.address,
    from: "draft",
    fields: preview.locales as string[],
    reason: a.reason,
  };
  // 1. The history first (committed on its own): the live page is never without it.
  await withGlobal(await getOrm(), async (em) => {
    addContentChange(em, a.userId, { ...change, action: a.action, to: "published" });
    await em.flush();
  });
  // 2. The content engine.
  try {
    await store.commit(mutations);
  } catch (e) {
    await withGlobal(await getOrm(), async (em) => {
      addContentChange(em, a.userId, { ...change, action: `${a.action}_failed`, to: "draft" });
      await em.flush();
    }).catch((err: unknown) =>
      logError("website: a page publish failed and its correcting history row was not written", {
        type: a.type,
        slug: a.slug,
        error: err instanceof Error ? err.name : "unknown",
      }),
    );
    throw e;
  }
  // 3. The schedule goes. A failure leaves a stale schedule that the cron later drops ("no changes
  //    waiting"); it never undoes the publish.
  await withGlobal(await getOrm(), (em) =>
    em.execute(`DELETE FROM website_page_schedules WHERE doc_type = ? AND slug = ?`, [
      g.type,
      g.slug,
    ]),
  ).catch((err: unknown) =>
    logWarn("website: a published page's schedule was not removed", {
      type: a.type,
      slug: a.slug,
      error: err instanceof Error ? err.name : "unknown",
    }),
  );
  return { published: preview.locales, changes: preview.changes, address: g.address };
}

export const publishWebsitePage = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/website/operator/pages/:docType/:slug/publish",
  },
  async (
    req: Idem & { docType: string; slug: string; locales?: ContentLocale[]; reason?: string },
  ): Promise<WebsitePublishResult> =>
    contentGuard(async () => {
      const o = await operatorToWrite({ stepUp: true });
      const reason = req.reason === undefined || req.reason === "" ? null : reasonOf(req.reason);
      const locales = (req.locales ?? []).filter(isLocale);
      const store = contentStore();
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: o.userId,
          op: `publishWebsitePage:${o.userId}:${req.docType}:${req.slug}`,
          key: req.idempotencyKey,
        },
        async () => {
          const done = await publishPage(store, {
            type: req.docType,
            slug: req.slug,
            locales,
            userId: o.userId,
            reason,
            action: "publish",
          });
          await contentTrail(o, {
            subject: "page",
            key: done.address,
            action: "publish",
            from: "draft",
            to: "published",
            fields: done.published,
          });
          return {
            page: await rowNow(store, req.docType, req.slug),
            published: done.published,
            changes: done.changes,
          };
        },
      );
    }),
);

// --- restore -------------------------------------------------------------------------------------

export const restoreWebsitePageVersion = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/website/operator/pages/:docType/:slug/restore",
  },
  async (
    req: Idem & {
      docType: string;
      slug: string;
      locale: ContentLocale;
      revision: string;
      reason: string;
    },
  ): Promise<WebsitePageRow> =>
    contentGuard(async () => {
      const o = await operatorToWrite({ stepUp: true });
      const reason = reasonOf(req.reason);
      if (!isLocale(req.locale))
        throw contentError.invalid(`locale must be one of ${LOCALES.join(", ")}`);
      if (!req.revision || req.revision.length > 128)
        throw contentError.invalid("revision is required");
      const store = contentStore();
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: o.userId,
          op: `restoreWebsitePageVersion:${o.userId}:${req.docType}:${req.slug}`,
          key: req.idempotencyKey,
        },
        async () => {
          const g = await groupOf(store, req.docType, req.slug);
          const pubDoc = g.docs[req.locale].published ?? g.docs[req.locale].draft;
          if (!pubDoc) throw contentError.state("this page has no document in that language");
          const id = baseId(pubDoc._id);
          const history = await historyOf(store, g);
          const entry = history.find(
            (e) =>
              e.revision === req.revision && e.locale === req.locale && e.action === "published",
          );
          if (!entry)
            throw contentError.state(
              "that version is not a published version of this page and language",
            );
          const snap = await store.revision(id, req.revision);
          if (!snap) throw contentError.state("that version can no longer be read");
          await store.commit([{ createOrReplace: { ...snap, _id: draftId(id) } }]);
          await withGlobal(await getOrm(), async (em) => {
            addContentChange(em, o.userId, {
              subject: "page",
              key: g.address,
              action: "restore",
              from: "published",
              to: "draft",
              fields: [req.locale],
              version: entry.version,
              reason,
            });
            await em.flush();
          });
          await contentTrail(o, {
            subject: "page",
            key: g.address,
            action: "restore",
            from: "published",
            to: "draft",
            fields: [req.locale],
            version: entry.version,
          });
          return rowNow(store, req.docType, req.slug);
        },
      );
    }),
);

// --- schedule ------------------------------------------------------------------------------------

const MAX_AHEAD_MS = 366 * 24 * 3_600_000;

export const scheduleWebsitePage = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/website/operator/pages/:docType/:slug/schedule",
  },
  async (
    req: Idem & {
      docType: string;
      slug: string;
      at: string;
      locales?: ContentLocale[];
      reason?: string;
    },
  ): Promise<WebsiteScheduleResult> =>
    contentGuard(async () => {
      const o = await operatorToWrite({ stepUp: true });
      const reason = req.reason === undefined || req.reason === "" ? null : reasonOf(req.reason);
      const at = new Date(req.at);
      if (Number.isNaN(at.getTime()))
        throw contentError.invalid(
          "at is not a date; use ISO format like 2026-12-01T09:00:00+04:00",
        );
      const ahead = at.getTime() - Date.now();
      if (ahead < 60_000) throw contentError.invalid("the time must be in the future");
      if (ahead > MAX_AHEAD_MS) throw contentError.invalid("the time must be within a year");
      const locales = (req.locales ?? []).filter(isLocale);
      const store = contentStore();
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: o.userId,
          op: `scheduleWebsitePage:${o.userId}:${req.docType}:${req.slug}`,
          key: req.idempotencyKey,
        },
        async () => {
          const g = await groupOf(store, req.docType, req.slug);
          const full = await loadFull(store, g);
          const preview = await publishPreview(store, g, full, locales);
          if (preview.locales.length === 0)
            throw contentError.state("there are no changes waiting on this page");
          if (!preview.canPublish)
            throw contentError.blocked("the checks fail: the page cannot be scheduled yet");
          await withGlobal(await getOrm(), async (em) => {
            await em.execute(
              `INSERT INTO website_page_schedules (doc_type, slug, publish_at, locales, scheduled_by, scheduled_at)
               VALUES (?, ?, ?, ?, ?, now())
               ON CONFLICT (doc_type, slug) DO UPDATE
                 SET publish_at = EXCLUDED.publish_at, locales = EXCLUDED.locales,
                     scheduled_by = EXCLUDED.scheduled_by, scheduled_at = now()`,
              [
                g.type,
                g.slug,
                at,
                `{${preview.locales.join(",")}}`,
                fromPublicId("user", o.userId),
              ],
            );
            addContentChange(em, o.userId, {
              subject: "page",
              key: g.address,
              action: "schedule",
              from: null,
              to: at.toISOString(),
              fields: preview.locales,
              reason,
            });
            await em.flush();
          });
          await contentTrail(o, {
            subject: "page",
            key: g.address,
            action: "schedule",
            to: at.toISOString(),
            fields: preview.locales,
          });
          return {
            page: await rowNow(store, req.docType, req.slug),
            scheduledFor: at.toISOString(),
          };
        },
      );
    }),
);

export const unscheduleWebsitePage = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/website/operator/pages/:docType/:slug/unschedule",
  },
  async (
    req: Idem & { docType: string; slug: string; reason?: string },
  ): Promise<WebsiteScheduleResult> =>
    contentGuard(async () => {
      const o = await operatorToWrite({ stepUp: true });
      const reason = req.reason === undefined || req.reason === "" ? null : reasonOf(req.reason);
      const store = contentStore();
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: o.userId,
          op: `unscheduleWebsitePage:${o.userId}:${req.docType}:${req.slug}`,
          key: req.idempotencyKey,
        },
        async () => {
          const g = await groupOf(store, req.docType, req.slug);
          await withGlobal(await getOrm(), async (em) => {
            const gone = await em.execute<{ publish_at: Date }[]>(
              `DELETE FROM website_page_schedules WHERE doc_type = ? AND slug = ? RETURNING publish_at`,
              [g.type, g.slug],
            );
            if (gone.length === 0) throw contentError.state("this page is not scheduled");
            addContentChange(em, o.userId, {
              subject: "page",
              key: g.address,
              action: "unschedule",
              from: asDate(gone[0]!.publish_at).toISOString(),
              to: null,
              reason,
            });
            await em.flush();
          });
          await contentTrail(o, { subject: "page", key: g.address, action: "unschedule" });
          return { page: await rowNow(store, req.docType, req.slug), scheduledFor: null };
        },
      );
    }),
);

// --- the cron that publishes what is due ---------------------------------------------------------

export interface DueResult {
  due: number;
  published: number;
  dropped: number;
  retry: number;
}

/**
 * The operator trail for a scheduled run (a cron has no session): recorded as the operator who set the
 * schedule up, through support's `recordScheduledOperatorAction`. Ids, languages and the action only; a
 * failure is logged, never thrown (the change is committed).
 */
async function scheduledTrail(
  userId: string,
  action: string,
  key: string,
  fields: readonly string[],
  note?: string,
): Promise<void> {
  try {
    await support.recordScheduledOperatorAction({
      operatorUserId: userId,
      action: `website.page_${action}`.replace(/[^a-z0-9_.]/g, "_"),
      body: [`page ${key}`, fields.length ? `fields: ${fields.join(", ")}` : null, note]
        .filter(Boolean)
        .join("; ")
        .slice(0, 1800),
      key: "website.page",
    });
  } catch (e) {
    logError("website: a scheduled run is not in the operator trail", {
      error: e instanceof Error ? e.name : "unknown",
    });
  }
}

/**
 * Whether the operator who scheduled still holds `website` (the roster capability, read now from support,
 * as every operator write does). "unknown" = support did not answer: the page stays scheduled and the
 * cron tries again next minute.
 */
export async function schedulerStillAllowed(userId: string): Promise<"yes" | "no" | "unknown"> {
  try {
    const { capabilities } = await support.operatorCapabilities({ userId });
    return capabilities.includes("website") ? "yes" : "no";
  } catch {
    return "unknown";
  }
}

/**
 * Publishes every scheduled page whose time has come, as the operator who scheduled it, but ONLY while
 * that operator still holds `website`: otherwise the schedule is dropped with a history row
 * (`schedule_dropped`) and an operator-trail entry. A blocked page is dropped the same way
 * (`schedule_failed`). Both the publish and the drops are in the history and in the operator trail.
 */
export async function runDuePages(
  now: Date,
  store: ContentStore = contentStore(),
): Promise<DueResult> {
  const dueRaw = await withGlobal(await getOrm(), (em) =>
    em.execute<ScheduleRow[]>(
      `SELECT doc_type, slug, publish_at, locales, scheduled_by, scheduled_at
         FROM website_page_schedules WHERE publish_at <= ? ORDER BY publish_at LIMIT 20`,
      [now],
    ),
  );
  const due = dueRaw.map((s) => ({ ...s, publish_at: asDate(s.publish_at) }));
  const out: DueResult = { due: due.length, published: 0, dropped: 0, retry: 0 };
  /** Removes the schedule and says why, in the history and in the operator trail. */
  const drop = async (
    s: (typeof due)[number],
    userId: string,
    action: "schedule_failed" | "schedule_dropped",
    note: string,
  ) => {
    out.dropped++;
    await withGlobal(await getOrm(), async (em) => {
      await em.execute(`DELETE FROM website_page_schedules WHERE doc_type = ? AND slug = ?`, [
        s.doc_type,
        s.slug,
      ]);
      addContentChange(em, userId, {
        subject: "page",
        key: `${s.doc_type}:${s.slug}`,
        action,
        from: s.publish_at.toISOString(),
        to: null,
      });
      await em.flush();
    });
    await scheduledTrail(userId, action, `${s.doc_type}:${s.slug}`, [], note);
  };
  for (const s of due) {
    const userId = toPublicId("user", s.scheduled_by) as string;
    const allowed = await schedulerStillAllowed(userId);
    if (allowed === "unknown") {
      out.retry++;
      continue;
    }
    if (allowed === "no") {
      logError(
        "website: a scheduled page was not published: its scheduler no longer holds website",
        {
          type: s.doc_type,
          slug: s.slug,
        },
      );
      await drop(
        s,
        userId,
        "schedule_dropped",
        "the operator who scheduled it no longer holds website",
      );
      continue;
    }
    try {
      const done = await publishPage(store, {
        type: s.doc_type,
        slug: s.slug,
        locales: asList(s.locales).filter(isLocale),
        userId,
        reason: null,
        action: "scheduled_publish",
      });
      out.published++;
      await scheduledTrail(userId, "scheduled_publish", done.address, done.published);
    } catch (e) {
      const unavailable = e instanceof Error && e.name === "ContentUnavailable";
      if (unavailable) {
        out.retry++;
        continue;
      }
      logError(
        "website: a scheduled page could not be published and was removed from the schedule",
        {
          type: s.doc_type,
          slug: s.slug,
          error: e instanceof Error ? e.name : "unknown",
        },
      );
      await drop(s, userId, "schedule_failed", "it could not be published");
    }
  }
  return out;
}

export const publishDueWebsitePages = api({}, async (): Promise<DueResult> =>
  guard(async () => runDuePages(new Date())),
);

export { groupOf, historyOf, publishPreview };
