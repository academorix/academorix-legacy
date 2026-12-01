/**
 * The legal republish, without the network: which documents it writes, what each one must hold,
 * how that differs from the live copy, and the mutations that bring the live copy in line. The
 * command (`./republish-legal-from-repo.ts`, run by the owner) reads the dataset and commits; this
 * module only computes, so `./__tests__/legal-republish.test.ts` checks it offline.
 *
 * Why it exists: the site never serves a legal document or the /legal index from the dataset
 * (`apps/academorix/landing/src/constants/marketing/content/legal-pin.constant.ts`), so the dataset's copies stay stale until someone
 * writes them. They still show in the Studio (read-only, `../src/constants/schema-types/documents/repo-pinned.constant.ts`),
 * so they should say what the site says.
 *
 * What a document holds is exactly what the site serves, built the way the site builds it:
 * - English: the landing's snapshot (`LOCAL_DOCS`), whose terms, privacy policy and DPA are
 *   `apps/academorix/help/src/internal/policies/legal/v1.0.1` through the generated `legal-v1.generated.ts` modules;
 * - Arabic and Russian: that English document drafted by the language's dictionary (`draftDoc`, the
 *   loader's `untranslated` for a pinned document), with the dictionaries the site loads
 *   (`apps/academorix/landing/public/i18n/<language>.json`). Arabic v1.0 is final; Russian v1.0 is the full English
 *   text with the "translation pending" notice and `noindex` (`dictionaryFor`), as on the site;
 * - converted field by field against the Studio schema (`./to-sanity.ts`, shared with the seed, so
 *   the `_key`s match the imported documents and a diff compares like with like).
 */
import type { Schema } from "sanity";

import type { AnyDoc } from "../../landing/src/constants/marketing/content/schema";
import {
  draftDoc,
  type Dictionary,
} from "../../landing/src/constants/marketing/content/translate.constant";
import { createConverter, type Json } from "./to-sanity";

/** The languages written: English, Arabic and Russian (the desk's main languages). */
export const REPUBLISH_LANGUAGES = ["en", "ar", "ru"] as const;
export type RepublishLanguage = (typeof REPUBLISH_LANGUAGES)[number];

/** The documents written, by type and slug: five legal documents and the /legal index page. */
export const REPUBLISH_SOURCES = [
  { type: "legal", slug: "terms" },
  { type: "legal", slug: "privacy" },
  { type: "legal", slug: "dpa" },
  { type: "legal", slug: "cookies" },
  { type: "legal", slug: "delete-account" },
  { type: "page", slug: "legal" },
] as const;

/** The seed's id: `legal-terms` in English, `legal-terms-ar` in Arabic. */
export function republishId(type: string, slug: string, language: string): string {
  const base = `${type}-${slug}`;
  return language === "en" ? base : `${base}-${language}`;
}

/** Every id the republish writes (18). */
export const REPUBLISH_IDS: readonly string[] = REPUBLISH_SOURCES.flatMap((s) =>
  REPUBLISH_LANGUAGES.map((l) => republishId(s.type, s.slug, l)),
);

/** One document as the dataset should hold it: its non-system fields. */
export interface Target {
  _id: string;
  _type: string;
  language: RepublishLanguage;
  fields: { [k: string]: Json };
}

export interface BuildInput {
  /** The compiled Studio schema (`createSchema({ name, types: schemaTypes })`). */
  schema: Schema;
  /** The landing's snapshot (`LOCAL_DOCS`): its `legal` and `page` documents. */
  docs: { readonly legal: readonly AnyDoc[]; readonly page: readonly AnyDoc[] };
  /** The site's dictionaries (`public/i18n/ar.json`, `ru.json` through `toDictionary`). */
  dictionaries: Readonly<Record<Exclude<RepublishLanguage, "en">, Dictionary>>;
}

/** Every target document, or the reasons it cannot be built (nothing is written then). */
export function buildTargets(input: BuildInput): { targets: Target[]; errors: string[] } {
  const errors: string[] = [];
  const converter = createConverter(input.schema, errors);
  const targets: Target[] = [];
  for (const source of REPUBLISH_SOURCES) {
    const en = input.docs[source.type].find((d) => d.slug === source.slug);
    if (!en) {
      errors.push(`${source.type}-${source.slug}: not in the landing's snapshot`);
      continue;
    }
    for (const language of REPUBLISH_LANGUAGES) {
      const _id = republishId(source.type, source.slug, language);
      const value: AnyDoc =
        language === "en" ? en : draftDoc(en, input.dictionaries[language], language).value;
      const doc = converter.toDocument(value, _id, "", language);
      if (!doc || typeof doc !== "object" || Array.isArray(doc)) continue;
      const fields: { [k: string]: Json } = {};
      for (const [k, v] of Object.entries(doc)) if (!k.startsWith("_")) fields[k] = v;
      targets.push({ _id, _type: en._type, language, fields });
    }
  }
  return { targets, errors };
}

/**
 * The former EU hosting place (Ireland, `eu-west-*`), which the legal text v1.0 never states
 * (ACA-2125). Encore Cloud itself stays: it is a sub-processor in the DPA's Annex C.
 */
const FORMER_HOSTING = /\bIreland\b|\beu-west-\d\b|أيرلندا|Ирланди/iu;

/**
 * Reasons a target must not be written: a hosting place the legal text no longer states, or a
 * string the company-name rule (ACA-2113) forbids (`documentViolations` from the web app's rule,
 * passed in so this module stays free of file reads).
 */
export function targetProblems(
  targets: readonly Target[],
  companyViolations: (doc: unknown) => string[],
): string[] {
  const problems: string[] = [];
  for (const t of targets) {
    const doc = { _id: t._id, _type: t._type, ...t.fields };
    for (const s of companyViolations(doc))
      problems.push(`${t._id}: company-name rule: "${s.slice(0, 80)}"`);
    for (const s of stringsIn(t.fields))
      if (FORMER_HOSTING.test(s)) problems.push(`${t._id}: former hosting: "${s.slice(0, 80)}"`);
  }
  const ids = new Set(targets.map((t) => t._id));
  for (const id of REPUBLISH_IDS) if (!ids.has(id)) problems.push(`${id}: not built`);
  return problems;
}

function* stringsIn(value: unknown): Generator<string> {
  if (typeof value === "string") yield value;
  else if (Array.isArray(value)) for (const v of value) yield* stringsIn(v);
  else if (value && typeof value === "object")
    for (const v of Object.values(value)) yield* stringsIn(v);
}

/** A live document as read with the `raw` perspective (published id or `drafts.` id). */
export interface LiveDoc {
  _id: string;
  _rev?: string;
  _type?: string;
  [k: string]: unknown;
}

/** One difference: `before` absent = added, `after` absent = removed. */
export interface FieldChange {
  path: string;
  before?: unknown;
  after?: unknown;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const keyOf = (v: unknown): string | undefined =>
  isObject(v) && typeof v._key === "string" ? v._key : undefined;

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * The differences between a live document and its target, field by field, down to each string. A
 * keyed array (`_key`) is matched by key (`sections[body]`), anything else by index; a reordered
 * keyed array is reported once as `order`. System fields (`_id`, `_rev`, `_createdAt`,
 * `_updatedAt`, ...) are ignored at the top level.
 */
export function diffFields(live: LiveDoc | null, target: Target): FieldChange[] {
  const changes: FieldChange[] = [];
  const top: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(live ?? {})) if (!k.startsWith("_")) top[k] = v;
  walk(top, target.fields, "", changes);
  return changes;
}

function walk(before: unknown, after: unknown, path: string, out: FieldChange[]): void {
  if (same(before, after)) return;
  if (before === undefined) {
    out.push({ path, after });
    return;
  }
  if (after === undefined) {
    out.push({ path, before });
    return;
  }
  const at = (k: string) => (path ? `${path}.${k}` : k);
  if (Array.isArray(before) && Array.isArray(after)) {
    const keyed = [...before, ...after].every((v) => keyOf(v) !== undefined);
    if (keyed) {
      const was = new Map(before.map((v) => [keyOf(v)!, v]));
      const now = new Map(after.map((v) => [keyOf(v)!, v]));
      for (const [k, v] of now) walk(was.get(k), v, `${path}[${k}]`, out);
      for (const [k, v] of was) if (!now.has(k)) out.push({ path: `${path}[${k}]`, before: v });
      const kept = [...now.keys()].filter((k) => was.has(k));
      const order = [...was.keys()].filter((k) => now.has(k));
      if (!same(kept, order)) out.push({ path: `${path} (order)`, before: order, after: kept });
      return;
    }
    for (let i = 0; i < Math.max(before.length, after.length); i++)
      walk(before[i], after[i], `${path}[${i}]`, out);
    return;
  }
  if (isObject(before) && isObject(after)) {
    for (const k of new Set([...Object.keys(after), ...Object.keys(before)])) {
      if (k === "_key") continue;
      walk(before[k], after[k], at(k), out);
    }
    return;
  }
  out.push({ path, before, after });
}

/** A mutation in the Sanity HTTP API's shape (what `client.transaction([...])` accepts). */
export type Mutation =
  | { createIfNotExists: { _id: string; _type: string; [k: string]: Json } }
  | {
      patch: {
        id: string;
        ifRevisionID?: string;
        set: { [k: string]: Json };
        unset?: string[];
      };
    }
  | { delete: { id: string } };

/** What the write does to one document, for the report. */
export interface Plan {
  target: Target;
  live: LiveDoc | null;
  draft: LiveDoc | null;
  changes: FieldChange[];
}

/**
 * The plan for every target: its live published copy (`live`, by `_id`), its unpublished draft
 * (`drafts.<id>`, which a publish discards) and the field changes.
 */
export function planAll(targets: readonly Target[], liveDocs: readonly LiveDoc[]): Plan[] {
  const byId = new Map(liveDocs.map((d) => [d._id, d]));
  return targets.map((target) => {
    const live = byId.get(target._id) ?? null;
    return {
      target,
      live,
      draft: byId.get(`drafts.${target._id}`) ?? null,
      changes: diffFields(live, target),
    };
  });
}

/**
 * The transaction that publishes every changed target: the published document is patched in place
 * (its `_createdAt` and translation links stay), guarded by the revision read in the same run
 * (`ifRevisionID`: an edit made in between fails the whole transaction, nothing half-written); a
 * missing one is created first; fields the target no longer has are unset; a pending draft is
 * deleted, as a publish does. Unchanged documents with no draft are left alone.
 */
export function mutationsFor(plans: readonly Plan[]): Mutation[] {
  const out: Mutation[] = [];
  for (const { target, live, draft, changes } of plans) {
    if (changes.length === 0 && !draft) continue;
    if (changes.length > 0) {
      if (!live)
        out.push({
          createIfNotExists: { _id: target._id, _type: target._type, ...target.fields },
        });
      const unset = live
        ? Object.keys(live).filter((k) => !k.startsWith("_") && !(k in target.fields))
        : [];
      out.push({
        patch: {
          id: target._id,
          ...(live?._rev ? { ifRevisionID: live._rev } : {}),
          set: target.fields,
          ...(unset.length ? { unset } : {}),
        },
      });
    }
    if (draft) out.push({ delete: { id: draft._id } });
  }
  return out;
}

const clip = (v: unknown, full: boolean): string => {
  const s = JSON.stringify(v) ?? "undefined";
  return full || s.length <= 160 ? s : `${s.slice(0, 157)}…`;
};

/** The dry-run report: one block per document, one line per field change. */
export function formatPlan(plans: readonly Plan[], full = false): string {
  const lines: string[] = [];
  for (const { target, live, draft, changes } of plans) {
    const state = !live ? "missing, will be created" : `rev ${String(live._rev)}`;
    const head = `${target._id} (${target.language}, ${state})`;
    if (changes.length === 0 && !draft) {
      lines.push(`= ${head}: matches the repo`);
      continue;
    }
    lines.push(
      `~ ${head}: ${changes.length} field change(s)${draft ? "; a draft will be discarded" : ""}`,
    );
    for (const c of changes) {
      if (c.before === undefined) lines.push(`    + ${c.path}: ${clip(c.after, full)}`);
      else if (c.after === undefined) lines.push(`    - ${c.path}: ${clip(c.before, full)}`);
      else {
        lines.push(`    ~ ${c.path}`);
        lines.push(`        live: ${clip(c.before, full)}`);
        lines.push(`        repo: ${clip(c.after, full)}`);
      }
    }
  }
  return lines.join("\n");
}
