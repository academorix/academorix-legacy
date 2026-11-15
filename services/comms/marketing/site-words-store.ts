import {
  SITE_FREE_SUFFIX,
  SITE_WORD_LIMITS,
  SITE_WORD_LOCALES,
  classifyWord,
  isSiteWordKey,
  wordArea,
  type SiteWordKind,
  type SiteWordLocale,
  type SiteWordText,
} from "@academorix/domain";
import { withGlobal } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { error as logError } from "encore.dev/log";

import SEED from "./seed/site-words.json";
import { EXTRA_WORDS } from "./site-words-extra";
import { getOrm } from "./orm";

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
  usedIn: string[];
  max: Record<SiteWordLocale, number>;
}

export interface CatalogueEntry extends WordMeta {
  text: SiteWordText;
}

interface SeedEntry {
  key: string;
  en?: string;
  ar?: string;
  ru?: string;
  where?: string[];
  limit?: number;
}

/** The seed file's phrases, whether it is a list or `{ words: [...] }`. */
const seedList = (): SeedEntry[] => {
  const raw = SEED as unknown;
  const list = Array.isArray(raw) ? raw : ((raw as { words?: unknown }).words ?? []);
  return list as SeedEntry[];
};

const DB_MAX = { en: 2000, ar: 2000, ru: 2500 } as const;

function limits(
  kind: SiteWordKind,
  declared: number | undefined,
  text: SiteWordText,
): Record<SiteWordLocale, number> {
  const base = declared ?? SITE_WORD_LIMITS[kind].en;
  const out = {} as Record<SiteWordLocale, number>;
  for (const l of SITE_WORD_LOCALES) {
    const wanted = l === "ru" ? Math.ceil(base * 1.25) : base;
    const longest = [...(text[l] ?? "")].length;
    out[l] = Math.min(DB_MAX[l], Math.max(wanted, longest));
  }
  return out;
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
    add(x.key, x.text, x.usedIn, x.limit);
  }
  return [...out.values()];
}

const json = (v: unknown) => JSON.stringify(v);

let ensured: Promise<void> | null = null;

/**
 * Add the phrases the seed has and the catalogue lacks (once per process; safe to run from several
 * at once, an advisory lock orders them). Nothing already there is changed.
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

async function seedCatalogue(): Promise<void> {
  const entries = catalogueSeed();
  await withGlobal(await getOrm(), async (em) => {
    await em.execute(`SELECT pg_advisory_xact_lock(hashtext('marketing.site_words.seed'))`);
    const have = new Set(
      (await em.execute<{ key: string }[]>(`SELECT key FROM site_word_keys`)).map((r) => r.key),
    );
    const fresh = entries.filter((e) => !have.has(e.key));
    if (!fresh.length) return;
    const now = new Date();
    const changes: Record<string, SiteWordText> = {};
    for (const e of fresh) changes[e.key] = e.text;
    const [v] = await em.execute<{ version: string }[]>(
      `INSERT INTO site_word_versions (status, author_name, note, changes, created_at, updated_at, submitted_at, decided_name, decided_at, published_at)
       VALUES ('published', 'Academorix', ?, ?::jsonb, ?, ?, ?, 'Academorix', ?, ?) RETURNING version::text AS version`,
      [have.size ? "New phrases" : "First version", json(changes), now, now, now, now, now],
    );
    const version = Number(v!.version);
    for (const e of fresh) {
      await em.execute(
        `INSERT INTO site_word_keys (key, area, kind, used_in, max_en, max_ar, max_ru, created_version)
         VALUES (?, ?, ?, ?::text[], ?, ?, ?, ?)`,
        [
          e.key,
          e.area,
          e.kind,
          `{${e.usedIn.map((u) => `"${u.replace(/["\\]/g, "")}"`).join(",")}}`,
          e.max.en,
          e.max.ar,
          e.max.ru,
          version,
        ],
      );
      for (const l of SITE_WORD_LOCALES) {
        const t = e.text[l];
        if (t)
          await em.execute(
            `INSERT INTO site_words (key, locale, text, version) VALUES (?, ?, ?, ?)`,
            [e.key, l, t, version],
          );
      }
    }
  });
}

// --- the live catalogue ---------------------------------------------------------------------------

export interface LiveCatalogue {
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

/** The catalogue's live version: the newest published one (0 before the first). */
async function liveVersion(em: EntityManager): Promise<number> {
  const [r] = await em.execute<{ v: string }[]>(
    `SELECT coalesce(max(version), 0)::text AS v FROM site_word_versions WHERE status = 'published'`,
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
          max_en: number;
          max_ar: number;
          max_ru: number;
        }[]
      >(`SELECT key, area, kind, used_in, max_en, max_ar, max_ru FROM site_word_keys`);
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
          max: { en: k.max_en, ar: k.max_ar, ru: k.max_ru },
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
 * The catalogue as it stood at version `v`: every published version up to it applied in order
 * (pure; exported for tests). A restore of version 13 is a draft that changes the live phrases
 * to this.
 */
export function replayVersions(
  published: readonly { version: number; changes: Record<string, SiteWordText> }[],
  upTo: number,
): Record<string, SiteWordText> {
  const out: Record<string, SiteWordText> = {};
  for (const v of [...published].sort((a, b) => a.version - b.version)) {
    if (v.version > upTo) break;
    for (const [key, text] of Object.entries(v.changes)) out[key] = { ...out[key], ...text };
  }
  return out;
}
