import {
  SITE_CORE_LOCALES,
  SITE_FREE_SUFFIX,
  SITE_WORD_LIMITS,
  SITE_WORD_LOCALES,
  classifyWord,
  isSiteWordKey,
  overridablePhrase,
  siteLimitFor,
  wordArea,
  wordPlacesOf,
  type SiteWordKind,
  type SiteWordLocale,
  type SiteWordText,
  type SiteWordUsedPlace,
} from "@academorix/domain";
import { withGlobal } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { appMeta } from "encore.dev";
import { error as logError } from "encore.dev/log";

import { isProduction, isStagingFamily } from "../../../../../../lib/seed/policy";

import SEED from "../../../database/seeders/site-words.json";
import { EXTRA_WORDS } from "../functions/site-words-extra";
import { getOrm } from "../../../database/orm";

/*
 * The platform word catalogue's store (sites revamp wave 3g; boards OpsWordCatalogue, EditorWords):
 * the seed (the sites' words in code, moved mechanically, plus the family emails' words), the live
 * copy per phrase, and the versions. Global by design: no tenant, so every read here is
 * `withGlobal`. Endpoints live in site-words.ts (served words, academy overrides) and
 * site-words-ops.ts (the operators' list, drafts, approvals).
 *
 * The seed fills a phrase the catalogue lacks and never touches one it has: once a phrase exists,
 * Ops owns its words. The version history starts with one published version holding every seeded
 * phrase; a later top-up (the seed gained a key) is its own published version.
 */

export interface WordMeta {
  key: string;
  kind: SiteWordKind;
  area: string;
  /** The sites app's source files that show the phrase. */
  usedIn: string[];
  /** The place ids those files (and the fixed list) stand for: "Trial booking", "Sticky bar". */
  places: SiteWordUsedPlace[];
  max: Record<SiteWordLocale, number>;
}

export interface CatalogueEntry extends WordMeta {
  text: SiteWordText;
}

/**
 * One phrase of the seed file: its key, one text per language code (`en`, `ar`, `ru` and, as the
 * translation wave lands, `hi`, `ur`, `bn`, `ml`, `fil`, `fa`, `zh-Hans`, `fr`, `es`, `pt-BR`, `de`,
 * `tr`: a language with no key has no text yet and shows the default's), where it is used and its
 * English limit.
 */
type SeedEntry = {
  key: string;
  where?: string[];
  limit?: number;
} & { [L in SiteWordLocale]?: string };

/** The seed file's phrases, whether it is a list or `{ words: [...] }`. */
const seedList = (): SeedEntry[] => {
  const raw = SEED as unknown;
  const list = Array.isArray(raw) ? raw : ((raw as { words?: unknown }).words ?? []);
  return list as SeedEntry[];
};

/** What a stored phrase may hold: English and Arabic 2000, Russian 2500 (the column's own check). */
const DB_MAX = { en: 2000, ar: 2000, ru: 2500 } as const;
/** A phrase's text is never longer than the column allows, in any language. */
const DB_TEXT_MAX = 2500;

/**
 * The limits of all fifteen languages from the three that are stored. English, Arabic and Russian
 * keep their stored limits; each of the twelve others is the English limit times its factor
 * (`siteLimitFor`), so a limit is never stored per new language and cannot drift from the rule.
 */
export function limitsFromStored(
  en: number,
  ar: number,
  ru: number,
): Record<SiteWordLocale, number> {
  const out = {} as Record<SiteWordLocale, number>;
  for (const l of SITE_WORD_LOCALES)
    out[l] =
      l === "en"
        ? en
        : l === "ar"
          ? ar
          : l === "ru"
            ? ru
            : Math.min(DB_TEXT_MAX, siteLimitFor(en, l));
  return out;
}

function limits(
  kind: SiteWordKind,
  declared: number | undefined,
  text: SiteWordText,
): Record<SiteWordLocale, number> {
  const base = declared ?? SITE_WORD_LIMITS[kind].en;
  const stored = {} as Record<(typeof SITE_CORE_LOCALES)[number], number>;
  for (const l of SITE_CORE_LOCALES) {
    const wanted = siteLimitFor(base, l);
    const longest = [...(text[l] ?? "")].length;
    stored[l] = Math.min(DB_MAX[l], Math.max(wanted, longest));
  }
  return limitsFromStored(stored.en, stored.ar, stored.ru);
}

const clean = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;

/**
 * Every phrase the catalogue starts with (pure; exported for tests): the seed file (its
 * claim-bearing phrases already split into a neutral form and a `<key>.free` form) and the extra
 * words. A phrase with no text at all (a blank the code used on purpose) is left out.
 */
export function catalogueSeed(): CatalogueEntry[] {
  const out = new Map<string, CatalogueEntry>();
  const add = (key: string, text: SiteWordText, usedIn: string[], declared: number | undefined) => {
    if (!isSiteWordKey(key)) return;
    if (!SITE_WORD_LOCALES.some((l) => text[l])) return;
    const base = key.endsWith(SITE_FREE_SUFFIX) ? key.slice(0, -SITE_FREE_SUFFIX.length) : key;
    const kind = classifyWord(base, text.en ?? text.ar ?? text.ru ?? "");
    out.set(key, {
      key,
      kind,
      area: wordArea(key) ?? "labels",
      usedIn,
      places: wordPlacesOf(usedIn, overridablePhrase(base)?.places ?? []),
      max: limits(kind, declared, text),
      text,
    });
  };
  for (const e of seedList()) {
    const original: SiteWordText = {};
    for (const l of SITE_WORD_LOCALES) {
      const v = clean(e[l]);
      if (v) original[l] = v;
    }
    const where = Array.isArray(e.where) ? e.where.filter((w) => typeof w === "string") : [];
    add(e.key, original, where, e.limit);
  }
  for (const x of EXTRA_WORDS) {
    // The extras write English, Arabic and Russian; the other twelve languages' words for the same
    // key may sit in the seed file (an entry with only the new language keys): they join here.
    add(x.key, { ...out.get(x.key)?.text, ...x.text }, x.usedIn, x.limit);
  }
  return [...out.values()];
}

const json = (v: unknown) => JSON.stringify(v);

let ensured: Promise<void> | null = null;

/**
 * Add the phrases the seed has and the catalogue lacks (once per process; safe to run from several
 * at once, an advisory lock orders them). In an environment where the seed may move live words
 * (everywhere but staging and production: `seedMovesLiveWords`) it also brings the words an
 * operator never touched up to the seed's newest. In staging and production a changed seed reaches
 * the live words through the Ops "Reseed" action only (`reseedCatalogue`).
 */
export function ensureCatalogue(): Promise<void> {
  ensured ??= seedCatalogue().catch((e) => {
    ensured = null;
    logError("site words: the catalogue could not be seeded", {
      error: e instanceof Error ? e.name : "unknown",
    });
    throw e;
  });
  return ensured;
}

/** Whether a changed seed may move live words by itself (never in staging and production). */
export function seedMovesLiveWords(): boolean {
  const env = appMeta().environment;
  return !isProduction(env) && !isStagingFamily(env);
}

// --- the seed over the catalogue ----------------------------------------------------------------------

/**
 * Phrases the seed replaced by another form (a counted word that was one string and is now a group of
 * plural forms). Nothing reads them any more; a reseed removes them from the live catalogue so Ops
 * does not list a word that does nothing. Only a key named here is ever removed: a phrase the seed
 * merely lacks is left alone. Version history keeps what they said (a restore skips a phrase the
 * catalogue no longer has).
 */
export const RETIRED_WORD_KEYS: readonly string[] = [
  "content.branchesCount",
  "content.coachCount",
  "content.coachCountOne",
  "content.photos",
  "content.programmes",
  "content.sessions",
  "content.sportsCount",
  "news.posts",
  "news.readMinutes",
  "results.noRecent",
  "results.playedCount.event",
  "results.playedCount.events",
  "results.playedCount.festival",
  "results.playedCount.festivals",
  "results.playedCount.match",
  "results.playedCount.matches",
  "results.teams",
];

/** What putting the seed over the catalogue does. Pure data: `plan` reads, `apply` writes. */
export interface SeedPlan {
  /** Phrases the catalogue lacks. */
  add: CatalogueEntry[];
  /**
   * Words to set: a language the phrase lacks (`replaces` false: only adds) or live words still the
   * seed's earlier ones (`replaces` true: moves what visitors read).
   */
  set: { key: string; locale: SiteWordLocale; text: string; replaces: boolean }[];
  /** Phrases whose live words differ from the seed and an operator has reworded: left alone. */
  keep: string[];
  /** Phrases whose facts (kind, area, where used, limits) the seed changed. */
  facts: CatalogueEntry[];
  /** Retired phrases the catalogue still holds: removed with their live words (their history stays). */
  retire: string[];
}

interface LiveRow {
  key: string;
  locale: SiteWordLocale;
  text: string;
  /** The version that set it was made by the seed (no operator author). */
  seeded: boolean;
}

/**
 * The plan for `entries` against what the catalogue holds (pure; exported for tests). A live word
 * the seed also wrote is still the seed's, so a changed seed text replaces it; a word an operator
 * set (or approved) stays. A language an operator cleared (`opsTouched`) is not filled again.
 */
export function planSeed(
  entries: readonly CatalogueEntry[],
  keys: ReadonlyMap<string, WordMeta>,
  live: readonly LiveRow[],
  opsTouched: ReadonlySet<string>,
): SeedPlan {
  const liveBy = new Map(live.map((r) => [`${r.key}|${r.locale}`, r]));
  const plan: SeedPlan = { add: [], set: [], keep: [], facts: [], retire: [] };
  const seeded = new Set(entries.map((e) => e.key));
  for (const key of RETIRED_WORD_KEYS) if (keys.has(key) && !seeded.has(key)) plan.retire.push(key);
  for (const e of entries) {
    const have = keys.get(e.key);
    if (!have) {
      plan.add.push(e);
      continue;
    }
    let kept = false;
    for (const l of SITE_WORD_LOCALES) {
      const want = e.text[l];
      if (!want) continue;
      const row = liveBy.get(`${e.key}|${l}`);
      if (!row) {
        if (!opsTouched.has(`${e.key}|${l}`))
          plan.set.push({ key: e.key, locale: l, text: want, replaces: false });
      } else if (row.text !== want) {
        if (row.seeded) plan.set.push({ key: e.key, locale: l, text: want, replaces: true });
        else kept = true;
      }
    }
    if (kept) plan.keep.push(e.key);
    if (
      have.kind !== e.kind ||
      have.area !== e.area ||
      SITE_WORD_LOCALES.some((l) => have.max[l] !== e.max[l]) ||
      have.usedIn.join("\u0000") !== e.usedIn.join("\u0000") ||
      have.places.join("\u0000") !== e.places.join("\u0000")
    )
      plan.facts.push(e);
  }
  return plan;
}

async function readPlan(em: EntityManager): Promise<SeedPlan> {
  const keyRows = await em.execute<
    {
      key: string;
      area: string;
      kind: SiteWordKind;
      used_in: string[];
      places: SiteWordUsedPlace[];
      max_en: number;
      max_ar: number;
      max_ru: number;
    }[]
  >(`SELECT key, area, kind, used_in, places, max_en, max_ar, max_ru FROM site_word_keys`);
  const keys = new Map<string, WordMeta>(
    keyRows.map((k) => [
      k.key,
      {
        key: k.key,
        kind: k.kind,
        area: k.area,
        usedIn: k.used_in ?? [],
        places: k.places ?? [],
        max: limitsFromStored(k.max_en, k.max_ar, k.max_ru),
      },
    ]),
  );
  const live = await em.execute<LiveRow[]>(
    `SELECT w.key, w.locale, w.text, (v.author_id IS NULL) AS seeded
       FROM site_words w LEFT JOIN site_word_versions v ON v.version = w.version`,
  );
  const touched = await em.execute<{ changes: Record<string, SiteWordText> }[]>(
    `SELECT changes FROM site_word_versions WHERE status = 'published' AND author_id IS NOT NULL`,
  );
  const opsTouched = new Set<string>();
  for (const t of touched)
    for (const [key, text] of Object.entries(t.changes ?? {}))
      for (const l of SITE_WORD_LOCALES) if (text[l] !== undefined) opsTouched.add(`${key}|${l}`);
  return planSeed(catalogueSeed(), keys, live, opsTouched);
}

const pgArray = (xs: readonly string[]): string =>
  `{${xs.map((u) => `"${u.replace(/["\\]/g, "")}"`).join(",")}}`;

/**
 * Write a plan as ONE published version (author: the platform). Returns the version, or null when
 * the plan changes no words (facts alone are updated in place, without a version).
 */
async function applyPlan(
  em: EntityManager,
  plan: SeedPlan,
  note: string,
  update: boolean,
): Promise<number | null> {
  for (const e of plan.facts)
    await em.execute(
      `UPDATE site_word_keys SET area = ?, kind = ?, used_in = ?::text[], places = ?::text[],
              max_en = ?, max_ar = ?, max_ru = ?
        WHERE key = ?`,
      [e.area, e.kind, pgArray(e.usedIn), pgArray(e.places), e.max.en, e.max.ar, e.max.ru, e.key],
    );
  // Retired phrases go with their platform words (site_words cascades); an academy's own override of a
  // retired phrase has no foreign key and stays (F64).
  if (update && plan.retire.length)
    await em.execute(`DELETE FROM site_word_keys WHERE key = ANY(?::text[])`, [
      pgArray(plan.retire),
    ]);
  const sets = update ? plan.set : plan.set.filter((x) => !x.replaces);
  if (!plan.add.length && !sets.length) return null;
  const changes: Record<string, SiteWordText> = {};
  for (const e of plan.add) changes[e.key] = { ...e.text };
  for (const x of sets) (changes[x.key] ??= {})[x.locale] = x.text;
  const now = new Date();
  const [v] = await em.execute<{ version: string }[]>(
    `INSERT INTO site_word_versions (status, author_name, note, changes, created_at, updated_at, submitted_at, decided_name, decided_at, published_at)
     VALUES ('published', 'Academorix', ?, ?::jsonb, ?, ?, ?, 'Academorix', ?, ?) RETURNING version::text AS version`,
    [note, json(changes), now, now, now, now, now],
  );
  const version = Number(v!.version);
  for (const e of plan.add) {
    await em.execute(
      `INSERT INTO site_word_keys (key, area, kind, used_in, places, max_en, max_ar, max_ru, created_version)
       VALUES (?, ?, ?, ?::text[], ?::text[], ?, ?, ?, ?)`,
      [
        e.key,
        e.area,
        e.kind,
        pgArray(e.usedIn),
        pgArray(e.places),
        e.max.en,
        e.max.ar,
        e.max.ru,
        version,
      ],
    );
  }
  for (const [key, text] of Object.entries(changes))
    for (const l of SITE_WORD_LOCALES) {
      const t = text[l];
      if (t)
        await em.execute(
          `INSERT INTO site_words (key, locale, text, version) VALUES (?, ?, ?, ?)
           ON CONFLICT (key, locale) DO UPDATE SET text = EXCLUDED.text, version = EXCLUDED.version`,
          [key, l, t, version],
        );
    }
  return version;
}

async function seedCatalogue(): Promise<void> {
  await withGlobal(await getOrm(), async (em) => {
    await em.execute(`SELECT pg_advisory_xact_lock(hashtext('marketing.site_words.seed'))`);
    const [{ n } = { n: "0" }] = await em.execute<{ n: string }[]>(
      `SELECT count(*)::text AS n FROM site_word_keys`,
    );
    const plan = await readPlan(em);
    await applyPlan(
      em,
      plan,
      Number(n) > 0 ? "New phrases" : "First version",
      seedMovesLiveWords(),
    );
  });
  memory = null;
}

/** What the seed would add, change and leave (read only; the Ops Reseed preview). */
export async function reseedPreview(): Promise<{ add: number; update: number; keep: number }> {
  const plan = await withGlobal(await getOrm(), (em) => readPlan(em));
  const updated = new Set([...plan.set.map((x) => x.key), ...plan.retire]);
  return { add: plan.add.length, update: updated.size, keep: plan.keep.length };
}

/**
 * Put the seed over the catalogue now: phrases it lacks are added, words no operator touched take
 * the seed's newest (one published version, "Seed update"); a phrase an operator reworded keeps its
 * words. Phrases the seed replaced (RETIRED_WORD_KEYS) are removed and counted in `update`.
 * Idempotent: a second run finds nothing to change and makes no version.
 */
export async function reseedCatalogue(): Promise<{
  version: number | null;
  add: number;
  update: number;
  keep: number;
}> {
  const out = await withGlobal(await getOrm(), async (em) => {
    await em.execute(`SELECT pg_advisory_xact_lock(hashtext('marketing.site_words.seed'))`);
    const plan = await readPlan(em);
    const version = await applyPlan(em, plan, "Seed update", true);
    return {
      version,
      add: plan.add.length,
      update: new Set([...plan.set.map((x) => x.key), ...plan.retire]).size,
      keep: plan.keep.length,
    };
  });
  memory = null;
  return out;
}

// --- the live catalogue ---------------------------------------------------------------------------

export interface LiveCatalogue {
  /**
   * The version number of the newest publication. Numbers are taken when a draft is opened, so this
   * can be lower than an earlier live version (an older draft approved after a seed version); it
   * changes on every publish and a number is never reused.
   */
  version: number;
  /** Every phrase's live text (the `.free` forms included). */
  words: Record<string, SiteWordText>;
  meta: Map<string, WordMeta>;
}

let memory: LiveCatalogue | null = null;

/** Test hook: forget the in-process copy and the seeding flag. */
export function resetCatalogueMemory(): void {
  memory = null;
  ensured = null;
}

/** Forget the in-process copy so the next read loads the catalogue again (called after a publish). */
export function forgetLiveCatalogue(): void {
  memory = null;
}

/**
 * The catalogue's live version: the most recently PUBLISHED one (0 before the first), not the
 * highest number. Version numbers are taken when a draft is created, so a draft opened before a
 * seed version and approved after it is live with the lower number.
 */
export async function liveVersion(em: EntityManager): Promise<number> {
  const [r] = await em.execute<{ v: string }[]>(
    `SELECT version::text AS v FROM site_word_versions WHERE status = 'published'
      ORDER BY published_at DESC NULLS LAST, version DESC LIMIT 1`,
  );
  return Number(r?.v ?? 0);
}

/**
 * The live words. Held in this process while the version is unchanged; when the database cannot
 * be read the last copy we had is answered (a site never loses its words to an outage), and only a
 * process that never had one fails.
 */
export async function liveCatalogue(): Promise<LiveCatalogue> {
  try {
    await ensureCatalogue();
    const orm = await getOrm();
    const version = await withGlobal(orm, liveVersion);
    if (memory && memory.version === version) return memory;
    const loaded = await withGlobal(orm, async (em) => {
      const keys = await em.execute<
        {
          key: string;
          area: string;
          kind: SiteWordKind;
          used_in: string[];
          places: SiteWordUsedPlace[];
          max_en: number;
          max_ar: number;
          max_ru: number;
        }[]
      >(`SELECT key, area, kind, used_in, places, max_en, max_ar, max_ru FROM site_word_keys`);
      const rows = await em.execute<{ key: string; locale: SiteWordLocale; text: string }[]>(
        `SELECT key, locale, text FROM site_words`,
      );
      return { keys, rows };
    });
    const words: Record<string, SiteWordText> = {};
    for (const r of loaded.rows) (words[r.key] ??= {})[r.locale] = r.text;
    const meta = new Map<string, WordMeta>(
      loaded.keys.map((k) => [
        k.key,
        {
          key: k.key,
          kind: k.kind,
          area: k.area,
          usedIn: k.used_in ?? [],
          places: k.places ?? [],
          max: limitsFromStored(k.max_en, k.max_ar, k.max_ru),
        },
      ]),
    );
    memory = { version, words, meta };
    return memory;
  } catch (e) {
    if (memory) return memory;
    throw e;
  }
}

/**
 * The catalogue as it stood right after version `v` was published: every published version applied
 * in publication order (by `publishedAt`, then by number), stopping after `v` (pure; exported for
 * tests). Versions without a publication time come first. When `v` is not in the list, every
 * version numbered up to it is applied in number order. A restore of version 13 is a draft that
 * changes the live phrases to this.
 */
export function replayVersions(
  published: readonly {
    version: number;
    publishedAt?: Date | string | null;
    changes: Record<string, SiteWordText>;
  }[],
  upTo: number,
): Record<string, SiteWordText> {
  const out: Record<string, SiteWordText> = {};
  const apply = (changes: Record<string, SiteWordText>) => {
    for (const [key, text] of Object.entries(changes)) out[key] = { ...out[key], ...text };
  };
  if (!published.some((v) => v.version === upTo)) {
    for (const v of [...published].sort((a, b) => a.version - b.version)) {
      if (v.version > upTo) break;
      apply(v.changes);
    }
    return out;
  }
  const at = (d: Date | string | null | undefined) => {
    const t = d === null || d === undefined ? Number.NaN : new Date(d).getTime();
    return Number.isNaN(t) ? Number.NEGATIVE_INFINITY : t;
  };
  const ordered = [...published].sort(
    (a, b) => at(a.publishedAt) - at(b.publishedAt) || a.version - b.version,
  );
  for (const v of ordered) {
    apply(v.changes);
    if (v.version === upTo) break;
  }
  return out;
}
