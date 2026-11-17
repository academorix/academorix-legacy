// Academorix file contract:
// Purpose: Operator endpoints for the activity feed, fallback report and content overview, the public fallback counter, and the retention purge of the counters.
// Boundary: what content-activity.action declares and nothing the rest of the content module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { withGlobal } from "@academorix/db";
import { api, type Query } from "encore.dev/api";

import { coded, guard } from "../../../../../../lib/errors";
import { operatorToRead } from "../../site_control/services/operator-authority.service";
import {
  asDate,
  asRedirectRow,
  checkOf,
  loadGroups,
  loadRedirectRows,
  loadSchedules,
  pageReach,
} from "../services/content-load.service";
import { loadNav, structureView } from "../../../../content-structure-api";
import { limitedBeacon } from "../../public_site/services/limit.service";
import {
  COUNTS_RETENTION_DAYS,
  FALLBACK_RULE,
} from "../../public_site/functions/limit-rule.function";
import {
  actionOf,
  baseId,
  countsOf,
  factsOf,
  idsOf,
  isLocale,
  latestUpdate,
  LOCALES,
  pageKey,
  type PageGroup,
} from "../functions/content-rule.function";
import { contentStore } from "../services/content-source.service";
import { ContentUnavailable, type ContentStore } from "../services/content-store.service";
import { navDocId } from "../functions/content-structure.function";
import { normalizePath } from "../../../../promotion-rule";
import type {
  ActivityType,
  ContentLocale,
  FallbackKind,
  PublicFallbackCounted,
  WebsiteActivityEntry,
  WebsiteActivityList,
  WebsiteContentOverview,
  WebsiteFallbackItem,
  WebsiteFallbackReport,
} from "../../../../content-wire";
import { ChangeRow } from "../../site_control/models/entities.model";
import { getOrm } from "../../../../orm";

/*
 * Activity (who changed or published what), the "served from fallback" report, the Website overview and the
 * public beacon the landing uses to say it served something from a fallback.
 *
 *   Activity   `website_changes` (every Ops write: pages, structure, redirects, promotions, status, providers,
 *              prices) merged with the content engine's own history (a change made in the editor). Writes the
 *              Ops bridge itself made are not repeated from the engine (they are in `website_changes`).
 *   Fallbacks  what the site reported in the last 7 days (counted per path and day, no personal data), plus
 *              pages Ops can see are missing a language (visitors there read English).
 */

const SUBJECT_TYPE: Record<string, ActivityType> = {
  page: "page",
  structure: "structure",
  redirect: "redirect",
  promotion: "promotion",
  status: "status",
  provider: "provider",
  catalogue: "price",
};

const SINCE_MS: Record<string, number> = {
  "24h": 86_400_000,
  "7d": 7 * 86_400_000,
  "30d": 30 * 86_400_000,
};

export async function activityEntries(
  store: ContentStore,
  groups: readonly PageGroup[] | null,
  since: Date | null,
): Promise<{ entries: WebsiteActivityEntry[]; engineAvailable: boolean }> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.find(ChangeRow, since ? { at: { $gte: since } } : {}, {
      orderBy: { at: "desc" },
      limit: 2000,
    }),
  );
  const entries: WebsiteActivityEntry[] = rows.map((c) => ({
    id: c.id as string,
    at: c.at.toISOString(),
    type: SUBJECT_TYPE[c.subject] ?? "page",
    action: c.action,
    subject: c.subjectKey,
    from: c.fromState ?? null,
    to: c.toState ?? null,
    fields: c.fields,
    version: c.version ?? null,
    reason: c.reason ?? null,
    actorUserId: c.actorUserId as string,
    engineAuthor: null,
    source: "ops" as const,
  }));
  if (!groups) return { entries, engineAvailable: false };
  try {
    const self = await store.self();
    const docs = new Map<string, { type: ActivityType; subject: string }>();
    for (const g of groups)
      for (const id of idsOf(g)) docs.set(baseId(id), { type: "page", subject: g.address });
    for (const l of LOCALES) docs.set(navDocId(l), { type: "structure", subject: "navigation" });
    const ids = [...docs.keys()];
    const txs = [];
    for (let i = 0; i < ids.length; i += 40)
      txs.push(...(await store.transactions(ids.slice(i, i + 40), 300)));
    const seen = new Set<string>();
    const authors = new Set<string>();
    const engine: WebsiteActivityEntry[] = [];
    for (const tx of txs) {
      if (since && new Date(tx.at) < since) continue;
      if (!tx.author || tx.author === self) continue;
      for (const m of tx.mutations) {
        const b = baseId(m.id);
        const d = docs.get(b);
        const key = `${tx.id}:${d?.type === "structure" ? "navigation" : b}`;
        if (!d || seen.has(key)) continue;
        seen.add(key);
        const a = actionOf(tx, b);
        if (a.action === "other") continue;
        authors.add(tx.author);
        engine.push({
          id: key,
          at: tx.at,
          type: d.type,
          action: a.action === "published" ? "publish" : a.action,
          subject: d.subject,
          from: null,
          to: null,
          fields: a.fields,
          version: null,
          reason: null,
          actorUserId: null,
          engineAuthor: { id: tx.author, name: null },
          source: "content_engine",
        });
      }
    }
    const names = await store.userNames([...authors]);
    for (const e of engine)
      if (e.engineAuthor)
        e.engineAuthor = { id: e.engineAuthor.id, name: names[e.engineAuthor.id] ?? null };
    return { entries: [...entries, ...engine], engineAvailable: true };
  } catch (e) {
    if (e instanceof ContentUnavailable) return { entries, engineAvailable: false };
    throw e;
  }
}

export const websiteActivity = api(
  { expose: true, auth: true, method: "GET", path: "/website/operator/activity" },
  async (req: {
    /** page, promotion, status, provider, price, structure, redirect. */
    type?: Query<string>;
    /** An Ops operator id, or part of a content-engine editor's name or id. */
    actor?: Query<string>;
    /** The action: publish, schedule, approve, set, add, remove, draft_saved... */
    result?: Query<string>;
    q?: Query<string>;
    /** 24h, 7d (default), 30d or all. */
    since?: Query<string>;
    limit?: Query<number>;
    cursor?: Query<string>;
  }): Promise<WebsiteActivityList> =>
    guard(async () => {
      const o = await operatorToRead();
      const store = contentStore();
      const groups = await loadGroups(store).catch(() => null);
      const ms = req.since === "all" ? null : (SINCE_MS[req.since ?? "7d"] ?? SINCE_MS["7d"]!);
      const since = ms === null ? null : new Date(Date.now() - ms);
      const { entries, engineAvailable } = await activityEntries(store, groups, since);
      entries.sort((a, b) => b.at.localeCompare(a.at));
      const q = (req.q ?? "").trim().toLowerCase();
      const actor = (req.actor ?? "").trim().toLowerCase();
      const matched = entries.filter((e) => {
        if (req.type && e.type !== req.type) return false;
        if (req.result && e.action !== req.result) return false;
        if (actor) {
          const who =
            `${e.actorUserId ?? ""} ${e.engineAuthor?.id ?? ""} ${e.engineAuthor?.name ?? ""}`.toLowerCase();
          if (!who.includes(actor)) return false;
        }
        if (
          q &&
          !`${e.subject} ${e.action} ${e.reason ?? ""} ${e.fields.join(" ")}`
            .toLowerCase()
            .includes(q)
        )
          return false;
        return true;
      });
      const limit = Math.min(Math.max(Math.trunc(req.limit ?? 50), 1), 500);
      const offset = Math.max(Number.parseInt(req.cursor ?? "0", 10) || 0, 0);
      return {
        entries: matched.slice(offset, offset + limit),
        total: entries.length,
        matched: matched.length,
        next: offset + limit < matched.length ? String(offset + limit) : null,
        engineAvailable,
        canEdit: o.canEdit,
      };
    }),
);

// --- fallbacks -----------------------------------------------------------------------------------

export const FALLBACK_KINDS: readonly FallbackKind[] = [
  "prices",
  "places_left",
  "words",
  "promotions",
  "navigation",
  "settings",
];

const SEES: Record<FallbackKind, WebsiteFallbackItem["visitorsSee"]> = {
  prices: "code_copy",
  places_left: "last_known",
  words: "english_only",
  promotions: "none",
  navigation: "code_copy",
  settings: "code_copy",
};

export async function fallbackReport(
  store: ContentStore,
  now: Date,
): Promise<WebsiteFallbackReport> {
  const reported = await withGlobal(await getOrm(), (em) =>
    em.execute<
      { kind: string; path: string; locale: string; hits: number; first_at: Date; last_at: Date }[]
    >(
      `SELECT kind, path, locale, sum(hits)::int AS hits, min(first_at) AS first_at, max(last_at) AS last_at
         FROM website_content_counts
        WHERE kind LIKE 'fallback_%' AND day >= (current_date - 7)
        GROUP BY kind, path, locale ORDER BY min(first_at)`,
    ),
  );
  const items: WebsiteFallbackItem[] = reported.map((r) => {
    const kind = r.kind.replace(/^fallback_/, "") as FallbackKind;
    return {
      id: `reported:${r.kind}:${r.path}:${r.locale}`,
      kind,
      where: r.path,
      visitorsSee: SEES[kind] ?? "none",
      locale: isLocale(r.locale) ? r.locale : null,
      since: asDate(r.first_at).toISOString(),
      lastSeen: asDate(r.last_at).toISOString(),
      hits: r.hits,
      origin: "reported" as const,
    };
  });
  let engineAvailable = true;
  try {
    const groups = await loadGroups(store);
    const reportedWords = new Set(items.filter((i) => i.kind === "words").map((i) => i.where));
    for (const g of groups) {
      const f = factsOf(g);
      if (!g.docs.en.published || reportedWords.has(g.address)) continue;
      const gone = f.missing.filter((l): l is ContentLocale => l !== "en");
      if (gone.length === 0) continue;
      const since = g.docs.en.published._updatedAt;
      items.push({
        id: `found:words:${pageKey(g.type, g.slug)}`,
        kind: "words",
        where: g.address,
        visitorsSee: "english_only",
        locale: gone.length === 1 ? gone[0]! : null,
        since,
        lastSeen: latestUpdate(g) ?? since,
        hits: 0,
        origin: "found",
      });
    }
  } catch (e) {
    if (!(e instanceof ContentUnavailable)) throw e;
    engineAvailable = false;
  }
  items.sort((a, b) => a.since.localeCompare(b.since));
  return {
    checkedAt: now.toISOString(),
    items,
    oldestSince: items[0]?.since ?? null,
    engineAvailable,
  };
}

export const websiteFallbacks = api(
  { expose: true, auth: true, method: "GET", path: "/website/operator/fallbacks" },
  async (): Promise<WebsiteFallbackReport> =>
    guard(async () => {
      await operatorToRead();
      return fallbackReport(contentStore(), new Date());
    }),
);

/** More distinct (kind, path) rows than this in one day count under `/other` (a flood cannot grow the table). */
const MAX_PATHS_PER_DAY = 300;

/**
 * The landing says it served something from a fallback (the code price book, the last known places left,
 * English words, ...). Counted per kind, path, language and day. No sign-in, no personal data, rate limited
 * per visitor; the answer is what is counted.
 */
export const publicWebsiteFallbackReport = api(
  { expose: true, auth: false, method: "POST", path: "/website/public/fallback-report" },
  async (req: { kind: string; path: string; locale?: string }): Promise<PublicFallbackCounted> =>
    guard(async () => {
      await limitedBeacon(FALLBACK_RULE);
      if (!(FALLBACK_KINDS as readonly string[]).includes(req.kind))
        throw coded.invalidArgument(
          "website_path_invalid",
          `kind must be one of ${FALLBACK_KINDS.join(", ")}`,
        );
      const path = normalizePath(req.path ?? "");
      if (!path)
        throw coded.invalidArgument(
          "website_path_invalid",
          "path must be a page path such as /pricing",
        );
      const locale = isLocale(req.locale) ? req.locale : "-";
      const kind = `fallback_${req.kind}`;
      const rows = await withGlobal(await getOrm(), async (em) => {
        const known = await em.execute<{ n: number }[]>(
          `SELECT count(*)::int AS n FROM website_content_counts WHERE kind = ? AND day = current_date AND path <> '/other'`,
          [kind],
        );
        const exists = await em.execute<{ n: number }[]>(
          `SELECT count(*)::int AS n FROM website_content_counts WHERE kind = ? AND path = ? AND locale = ? AND day = current_date`,
          [kind, path, locale],
        );
        const at = exists[0]!.n === 0 && known[0]!.n >= MAX_PATHS_PER_DAY ? "/other" : path;
        return em.execute<{ hits: number; day: string }[]>(
          `INSERT INTO website_content_counts (kind, path, locale, day, hits, first_at, last_at)
           VALUES (?, ?, ?, current_date, 1, now(), now())
           ON CONFLICT (kind, path, locale, day)
             DO UPDATE SET hits = website_content_counts.hits + 1, last_at = now()
           RETURNING hits, day::text AS day`,
          [kind, at, locale],
        );
      });
      return {
        kind: req.kind as FallbackKind,
        path,
        locale: isLocale(locale) ? (locale as ContentLocale) : null,
        day: rows[0]!.day,
        count: rows[0]!.hits,
      };
    }),
);

/**
 * The daily retention of the counters above (`website_content_counts`): rows whose day is older than
 * `COUNTS_RETENTION_DAYS` go. The reports read 7 and 30 days, so nothing a screen shows is lost.
 */
export async function purgeCounts(now: Date = new Date()): Promise<{ purged: number }> {
  const cutoff = new Date(now.getTime() - COUNTS_RETENTION_DAYS * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<{ n: number }[]>(
      `WITH gone AS (DELETE FROM website_content_counts WHERE day < ?::date RETURNING 1)
       SELECT count(*)::int AS n FROM gone`,
      [cutoff],
    ),
  );
  return { purged: rows[0]?.n ?? 0 };
}

export const purgeWebsiteContentCounts = api({}, async (): Promise<{ purged: number }> =>
  guard(async () => purgeCounts()),
);

// --- overview ------------------------------------------------------------------------------------

type Snapshot = {
  at: string;
  pages: NonNullable<WebsiteContentOverview["pages"]>;
  structure: NonNullable<WebsiteContentOverview["structure"]>;
};
/** The last counts read while the content engine answered (shown, marked "as of", when it does not). */
let lastGood: Snapshot | null = null;

export const websiteContentOverview = api(
  { expose: true, auth: true, method: "GET", path: "/website/operator/content-overview" },
  async (): Promise<WebsiteContentOverview> =>
    guard(async () => {
      const o = await operatorToRead();
      const store = contentStore();
      const now = new Date();
      const db = await loadRedirectRows();
      const rows = db.map(asRedirectRow);
      let groups: PageGroup[] | null = null;
      let pages: WebsiteContentOverview["pages"] = null;
      let structure: WebsiteContentOverview["structure"] = null;
      let asOf: string | null = null;
      let state: "ok" | "unreachable" = "ok";
      try {
        const loaded = await loadGroups(store);
        groups = loaded;
        const schedules = await loadSchedules();
        const c = countsOf(loaded, new Set(schedules.keys()));
        const published = loaded.filter((g) => !!g.docs.en.published).length;
        pages = {
          total: c.all,
          published,
          drafts: c.drafts,
          scheduled: c.scheduled,
          changes: c.changes,
          missingLanguage: c.missingLanguage,
          missingByLocale: Object.fromEntries(
            LOCALES.map((l) => [
              l,
              loaded.filter((g) => !g.docs[l].published && !g.docs[l].draft).length,
            ]),
          ) as Record<ContentLocale, number>,
        };
        try {
          const nav = await loadNav(store);
          const view = await structureView(store, o.canEdit, nav);
          structure = {
            menuGroups: view.groups.length,
            barTopics: view.groups.flatMap((g) => g.pages).reduce((n, p) => n + p.topics.length, 0),
            checkedAt: view.check.checkedAt,
            pagesWithoutBar: view.check.warnings.map((w) => w.href),
            problems: view.check.problems.length,
            unpublishedChanges: view.changes.length,
          };
        } catch (e) {
          if (!(e instanceof ContentUnavailable)) throw e;
        }
        asOf = now.toISOString();
        if (structure) lastGood = { at: asOf, pages, structure };
      } catch (e) {
        if (!(e instanceof ContentUnavailable)) throw e;
        state = "unreachable";
        if (lastGood) {
          pages = lastGood.pages;
          structure = lastGood.structure;
          asOf = lastGood.at;
        }
      }
      const reach = groups ? pageReach(groups) : () => true;
      const checks = db.map((r) => checkOf(rows, asRedirectRow(r), reach));
      const hits = await withGlobal(await getOrm(), (em) =>
        em.execute<{ n: number | null }[]>(
          `SELECT sum(hits)::int AS n FROM website_content_counts WHERE kind = 'redirect' AND day >= (current_date - 7)`,
        ),
      );
      const fb = await fallbackReport(store, now).catch(() => null);
      const { entries } = await activityEntries(
        store,
        groups,
        new Date(now.getTime() - SINCE_MS["30d"]!),
      ).catch(() => ({ entries: [] as WebsiteActivityEntry[] }));
      entries.sort((a, b) => b.at.localeCompare(a.at));
      return {
        source: store.mode,
        engine: { state, checkedAt: now.toISOString(), asOf },
        pages,
        structure,
        redirects: {
          total: db.length,
          hits7d: hits[0]?.n ?? 0,
          loops: checks.filter((c) => c.state === "loop").length,
          chains: checks.filter((c) => c.state === "chain").length,
        },
        fallbacks: { count: fb?.items.length ?? 0, oldestSince: fb?.oldestSince ?? null },
        recent: entries.slice(0, 5),
        canEdit: o.canEdit,
      };
    }),
);
