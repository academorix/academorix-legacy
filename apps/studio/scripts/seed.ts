/**
 * Seed: converts the landing's build-time fallback snapshot (`apps/web/lib/marketing/content`)
 * into Sanity documents and writes two files for `sanity dataset import`. It never talks to the
 * dataset.
 *
 * - `seed/landing.ndjson`         — every English document (`language: "en"`), incl. `navigation-en`
 *   and `siteSettings-en` (import with `--missing`);
 * - `seed/landing-en-replace.ndjson` — the English documents changed since the first import
 *   (`REPLACE_EN`; import with `--replace`);
 * - one file per entry of `CHANGE_SETS` (`seed/change-*.ndjson`, `seed/cutover-*.ndjson`) — a change set: named
 *   English documents with their Arabic twins and metadata, to import one change alone;
 * - `seed/landing-ar-full.ndjson` — the Arabic draft of **every** English document (built from the
 *   dictionaries in `content/ar/*`; `<type>-<slug>-ar`, `navigation-ar`, `siteSettings-ar`) plus a
 *   `translation.metadata` document per page-builder document linking EN ↔ AR, in the
 *   doc-i18n v6 shape (`language` on each item). Legal drafts are `translationPending` + noindex.
 *
 *   pnpm --filter @academorix/studio seed           # writes both files, validates everything
 *   pnpm --filter @academorix/studio seed --check   # validates only (used by `test`)
 *
 * Checks (any failure exits 1, nothing is written):
 * - schema conformance: every field exists in the Studio schema, option-list values are allowed,
 *   `_key`s and `_id`s are unique (`convert*` below);
 * - Studio validation rules, offline: required, min/max, regex and custom rules (`./validate.ts`);
 * - Arabic completeness: every prose string has a translation, no dictionary entry conflicts, every
 *   `titleMark` is a substring of its Arabic title;
 * - round-trip: each document, projected the way the landing's GROQ projects it and passed through
 *   the landing's `normalize.ts`, equals the TS value it came from.
 *
 * Runs under `jiti`, not `sanity exec`: from Sanity v6 `sanity exec` loads scripts through Vite's
 * SSR module runner, which rejects named imports from CommonJS packages (`rrule`, reached via the
 * landing's local content → @academorix/domain). The script needs no Studio context — only the
 * schema and the local content — so plain Node + jiti is enough.
 *
 * Deterministic output: `_id` is `<type>-<slug>` (`-ar` suffix for Arabic; dot-free — ids with dots
 * are private in Sanity), singletons are `<type>-<language>`, and every generated `_key` is a hash
 * of its path, so EN and AR array items share keys.
 */
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { createSchema, type SchemaType } from "sanity";

import {
  arabicDoc,
  arabicNavigation,
  arabicSiteSettings,
  conflictingEntries,
} from "../../web/lib/marketing/content/ar";
import { LOCAL_LIBRARY } from "../../web/lib/marketing/content/library";
import {
  LOCAL_DOCS,
  LOCAL_NAVIGATION,
  LOCAL_SITE_SETTINGS,
} from "../../web/lib/marketing/content/local";
import {
  toDoc,
  toLibraryDoc,
  toNavigation,
  type RawDoc,
  type RawLibraryDoc,
} from "../../web/lib/sanity/normalize";
import { LIBRARY_TYPES, PAGE_BUILDER_TYPES, schemaTypes } from "../schemaTypes";
import { CASE_STUDY_DRAFTS } from "./case-study-drafts";
import { validateDocument } from "./validate";

const LANGUAGE = "en";
const CHECK_ONLY = process.argv.includes("--check");
const SEED_DIR = resolve(import.meta.dirname, "..", "seed");
const OUT = resolve(SEED_DIR, "landing.ndjson");
const OUT_AR = resolve(SEED_DIR, "landing-ar-full.ndjson");
const OUT_EN_REPLACE = resolve(SEED_DIR, "landing-en-replace.ndjson");
const OUT_LIBRARY = resolve(SEED_DIR, "library.ndjson");
const OUT_DRAFTS = resolve(SEED_DIR, "case-studies-drafts.ndjson");
/**
 * English documents whose content changed after the first import (2026-09-28): `--missing`
 * would skip them, so they are also written to `landing-en-replace.ndjson` for a `--replace`
 * import. siteSettings gained the site-wide copy; page-home's appShowcase gained its slides.
 * Clear this list once they are imported.
 */
const REPLACE_EN = new Set([
  // 2026-09-29: also gained `preferences` (footer language + currency pickers), and the
  // redesigned consent card's copy (`consent.*`: preferences view, category descriptions,
  // "Privacy choices" footer link). `siteSettings-ar` is replaced by `landing-ar-full.ndjson`.
  "siteSettings-en",
  "page-home",
  // 2026-09-29: SEO descriptions shortened to ≤160 characters.
  "page-features",
  "page-safety",
  "page-trust",
  // 2026-09-29: /ai became "The Academorix Engine"; the AI mega-menu became one link; the
  // resource hubs list real documents; System status moved to status.academorix.com.
  "page-ai",
  "page-resources",
  "navigation-en",
  "resource-blog",
  "resource-guides",
  "resource-templates",
  "resource-case-studies",
  "resource-webinars",
  "resource-help",
  "resource-changelog",
  // 2026-09-29 / 2026-10-04: pricing (plans, limits and trial from `@academorix/domain`; VAT
  // "not currently charged"), shared on page-home's teaser. 2026-10-18: QAR / KWD / BHD / OMR
  // price points and regions (row 5.16); `siteSettings-en` gained their currency labels.
  // 2026-11-15 (owner pricing decisions D1–D29): Business 1,099, Enterprise from 3,299 with
  // 2,000 athletes, USD from the price book, extra-athlete prices, add-ons by plan, FAQ;
  // page-ai's plan answer moved to footage hours (it is listed above). Review round
  // (2026-11-14): only live offers; priced-but-not-purchasable add-ons in a "Coming soon"
  // pricingAddOns section; `siteSettings-en` labels.pricing.noOverage / upgradeInstead now read
  // "coming soon" (siteSettings-en is listed above).
  "page-pricing",
  "solution-sports-academies",
  // 2026-09-29: "Guardian" for the role and legal acts, "Family" for people-facing places
  // (`solution-families` replaces `solution-parents`; next.config.mjs redirects the old URL).
  "page-solutions",
  "solution-families",
  "solution-academy-owners",
  "solution-gyms-and-activity-centres",
  "solution-schools",
  "solution-swim-schools",
  // 2026-09-29: legal drafts for counsel review (Figentra Technologies FZ-LLC), each with the
  // "Pending legal review — English prevails" notice; About gained "Who we are".
  "legal-terms",
  "legal-privacy",
  "legal-dpa",
  "legal-cookies",
  "page-legal",
  "page-about",
  // 2026-10-11 (landing launch): hosting stated truthfully as EU (Encore Cloud, Ireland) in the
  // Trust center, page-safety, page-ai and the legal drafts (above); sub-processor rows for
  // Neon, Twilio / Unifonic and Intercom; Careers points to the contact page; siteSettings-en
  // gained `forms.beta` and the store buttons' beta labels. page-download is new (imported by
  // `--missing`).
  "page-careers",
  // 2026-11-11 (owner decision: desktop apps are direct downloads): /download leads with the
  // visitor's device and lists Mac, Windows, iPhone / iPad and Android (`appDownloads`);
  // `siteSettings-en` gained the Mac / Windows "email me" options; navigation links the page.
  "page-download",
  // 2026-11-14: page-home (above) changed again: see CHANGE_SETS, `change-2026-11-14-home.ndjson`.
]);

/**
 * Small change sets, each written to its own file: the English documents named here, their
 * Arabic twins (`arabicIdOf`) and their `translation.metadata`. Import one with `--replace` to ship
 * that change alone; `landing-en-replace.ndjson` and `landing-ar-full.ndjson` carry far more
 * (safety, trust, legal, AI, pricing, site settings) and must not be imported for a small change.
 */
const CHANGE_SETS: Readonly<Record<string, readonly string[]>> = {
  // 2026-11-14, SAFE TO IMPORT NOW: the home page's per-persona link text
  // (`personas[].linkLabel`; deploy the Studio schema first), the sports FAQ counted from the
  // registry and the sport pages, and the AI teaser badge "Beta" without the sparkle. No
  // residency, hosting or legal text. Diff the live page-home / page-home-ar first: `--replace`
  // discards Studio edits made since the last import.
  "change-2026-11-14-home.ndjson": ["page-home"],
  // NOT BEFORE PRODUCTION RUNS IN me-central-1 (owner rule: personal data stays in the UAE;
  // docs/HANDOVER.md 5.1: production is on Encore Cloud until the cutover). Hosting stated as the
  // UAE (AWS me-central-1) on /safety, /trust (residency, backups, sub-processors: AWS, Encore
  // Cloud for deployment and tracing only, Amazon Bedrock), the residency labels in site settings
  // and the legal drafts (terms, privacy, DPA: counsel review first); /ai as in the repo (stored
  // in the UAE; AI processed by the Claude API in the US, or Amazon Bedrock in the EU). On the
  // same day: regenerate and deploy the public help corpus (it is built from these pages); the
  // flag `ai.publicHelp` stays off until production runs in me-central-1; and send academies the
  // sub-processor change notice the DPA promises before the change.
  "cutover-uae-residency.ndjson": [
    "page-safety",
    "page-trust",
    "siteSettings-en",
    "legal-terms",
    "legal-privacy",
    "legal-dpa",
    "page-ai",
  ],
};

/** The Arabic twin's id: `siteSettings-en` → `siteSettings-ar`, `page-home` → `page-home-ar`. */
const arabicIdOf = (id: string) => (id.endsWith("-en") ? `${id.slice(0, -3)}-ar` : `${id}-ar`);
/**
 * Documents that were imported before and no longer exist in the snapshot. A human deletes
 * them after the imports (the seed prints the command); an import never deletes anything.
 */
const STALE_IDS = [
  "resource-status",
  "resource-status-ar",
  "translation-metadata-resource-status",
  // 2026-09-29: `/solutions/parents` became `/solutions/families` (solution-families).
  "solution-parents",
  "solution-parents-ar",
  "translation-metadata-solution-parents",
  // 2026-09-29: the family-communication library articles dropped "parent" from their slugs
  // (library.ndjson has the new documents; next.config.mjs redirects the old URLs).
  "post-parent-communication-without-the-message-storm",
  "post-parent-communication-without-the-message-storm-ar",
  "translation-metadata-post-parent-communication-without-the-message-storm",
  "post-parent-communication-playbook",
  "post-parent-communication-playbook-ar",
  "translation-metadata-post-parent-communication-playbook",
];
/** Superseded by `landing-ar-full.ndjson` (partial stubs); removed when the seed runs. */
const OLD_AR = resolve(SEED_DIR, "landing-ar.ndjson");

const schema = createSchema({ name: "seed", types: schemaTypes });
const errors: string[] = [];

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type Out = Json | undefined;

/** `NavFeatured.kind` → the Sanity type that stores that variant. */
const FEATURED_TYPES: Record<string, string> = {
  ai: "navFeaturedAi",
  preview: "navFeaturedPreview",
  whatsNew: "navFeaturedWhatsNew",
  trust: "navFeaturedTrust",
  engine: "navFeaturedEngine",
};

function isType(type: SchemaType | undefined, name: string): boolean {
  for (let t: SchemaType | undefined = type; t; t = t.type) if (t.name === name) return true;
  return false;
}

function keyFor(path: string, index: number): string {
  return createHash("sha1").update(`${path}[${index}]`).digest("hex").slice(0, 12);
}

function allowed(type: SchemaType): unknown[] | undefined {
  const list = (type.options as { list?: (string | number | { value: unknown })[] } | undefined)
    ?.list;
  return list?.map((o) => (typeof o === "object" ? o.value : o));
}

function convert(value: unknown, type: SchemaType, path: string): Out {
  if (value === null || value === undefined) return undefined;

  if (isType(type, "slug")) return { _type: "slug", current: String(value) };

  // Mixed-type cells: `"yes"` / `{ text }` → `{ verdict, text }`.
  if (isType(type, "comparisonCell") || isType(type, "pricingCell")) {
    if (typeof value === "string") return { _type: type.name, verdict: value };
    if (typeof value === "object" && "text" in value) {
      return { _type: type.name, verdict: "text", text: String((value as { text: unknown }).text) };
    }
    errors.push(`${path}: not a verdict or { text }`);
    return undefined;
  }
  // `string[][]` rows → `tableRow { cells }`.
  if (isType(type, "tableRow") && Array.isArray(value)) {
    return { _type: "tableRow", cells: value.map(String) };
  }

  switch (type.jsonType) {
    case "string": {
      if (typeof value !== "string") {
        errors.push(`${path}: expected a string, got ${typeof value}`);
        return undefined;
      }
      const list = allowed(type);
      if (list && !list.includes(value))
        errors.push(`${path}: "${value}" is not in the option list`);
      return value;
    }
    case "number": {
      if (typeof value !== "number") errors.push(`${path}: expected a number`);
      const list = allowed(type);
      if (list && !list.includes(value))
        errors.push(`${path}: ${String(value)} is not in the option list`);
      return value as number;
    }
    case "boolean":
      if (typeof value !== "boolean") errors.push(`${path}: expected a boolean`);
      return value as boolean;
    case "array":
      return convertArray(value, type, path);
    case "object":
      return convertObject(value, type, path);
    default:
      errors.push(
        `${path}: unsupported schema type ${String((type as { jsonType?: string }).jsonType)}`,
      );
      return undefined;
  }
}

function convertObject(value: unknown, type: SchemaType, path: string, memberName?: string): Out {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    errors.push(`${path}: expected an object`);
    return undefined;
  }
  const fields = (type as { fields?: { name: string; type: SchemaType }[] }).fields ?? [];
  const out: { [k: string]: Json } = {};
  // Named object types carry `_type`, as the Studio writes them.
  const named =
    memberName ?? (type.name !== "object" && schema.has(type.name) ? type.name : undefined);
  if (named) out._type = named;
  for (const [k, v] of Object.entries(value)) {
    if (k === "_type" || k === "_key" || k === "_id") continue;
    const field = fields.find((f) => f.name === k);
    if (!field) {
      errors.push(`${path}.${k}: field is not in the Sanity schema for ${type.name}`);
      continue;
    }
    const converted = convert(v, field.type, `${path}.${k}`);
    if (converted !== undefined) out[k] = converted;
  }
  return out;
}

function convertArray(value: unknown, type: SchemaType, path: string): Out {
  const members = (type as { of?: SchemaType[] }).of ?? [];
  // `NavMenu.featured` is a single union object in TS and a one-item array in Sanity.
  if (!Array.isArray(value) && typeof value === "object" && value !== null && "kind" in value) {
    const { kind, ...rest } = value as { kind: string };
    const t = FEATURED_TYPES[kind];
    if (!t) errors.push(`${path}: unknown featured kind "${kind}"`);
    value = [{ ...rest, _type: t }];
  }
  if (!Array.isArray(value)) {
    errors.push(`${path}: expected an array`);
    return undefined;
  }

  const keys = new Set<string>();
  return value.map((item, i) => {
    const itemPath = `${path}[${i}]`;
    // Primitive members (string[] / number[]).
    if (typeof item !== "object" || item === null) {
      const primitive = members.find((m) => m.jsonType === typeof item);
      if (primitive) return convert(item, primitive, itemPath) as Json;
    }
    const wanted = (item as { _type?: string } | null)?._type;
    const member =
      members.find((m) => m.name === wanted) ??
      (members.filter((m) => m.jsonType === "object").length === 1
        ? members.find((m) => m.jsonType === "object")
        : undefined);
    if (!member) {
      errors.push(`${itemPath}: no array member for _type "${String(wanted)}"`);
      return null;
    }
    const converted =
      isType(member, "comparisonCell") ||
      isType(member, "pricingCell") ||
      isType(member, "tableRow")
        ? convert(item, member, itemPath)
        : convertObject(item, member, itemPath, member.name);
    if (!converted || typeof converted !== "object" || Array.isArray(converted)) return null;
    const key = (item as { _key?: string } | null)?._key ?? keyFor(path, i);
    if (keys.has(key)) errors.push(`${itemPath}: duplicate _key "${key}"`);
    keys.add(key);
    return { _key: key, ...converted, _type: member.name };
  });
}

function toDocument(
  value: { _type: string },
  _id: string,
  createdAt: string,
  language: string = LANGUAGE,
): Json {
  const type = schema.get(value._type);
  if (!type) {
    errors.push(`${_id}: no schema type ${value._type}`);
    return null;
  }
  const body = convertObject(value, type, _id) as { [k: string]: Json };
  return { ...body, _id, _type: value._type, _createdAt: createdAt, language };
}

// Seed documents in the order the local content lists them; the loader orders by `_createdAt`.
const base = Date.parse("2026-09-28T00:00:00Z");
let n = 0;
const stamp = () => new Date(base + 1000 * n++).toISOString();

type Doc = { _id: string; _type: string } & { [k: string]: Json };

/** A converted document plus the TS value it came from (for the round-trip check). */
interface Built {
  doc: Doc;
  source: unknown;
  kind: "doc" | "navigation" | "siteSettings" | "library";
}

const english: Built[] = [];
const arabic: Built[] = [];
const metadata: Json[] = [];

const conflicts = conflictingEntries();
if (conflicts.length)
  errors.push(
    `content/ar: conflicting translations for ${conflicts.map((c) => `"${c}"`).join(", ")}`,
  );

function reportMissing(id: string, missing: { path: string; text: string }[]) {
  for (const m of missing) errors.push(`${id}.${m.path}: no Arabic for "${m.text}"`);
}

for (const docs of Object.values(LOCAL_DOCS)) {
  for (const doc of docs) {
    const enId = `${doc._type}-${doc.slug}`;
    const en = toDocument(doc, enId, stamp()) as Doc;
    english.push({ doc: en, source: doc, kind: "doc" });
  }
}
english.push({
  doc: toDocument(LOCAL_NAVIGATION, `navigation-${LANGUAGE}`, stamp()) as Doc,
  source: LOCAL_NAVIGATION,
  kind: "navigation",
});
english.push({
  doc: toDocument(LOCAL_SITE_SETTINGS, `siteSettings-${LANGUAGE}`, stamp()) as Doc,
  source: LOCAL_SITE_SETTINGS,
  kind: "siteSettings",
});

// Arabic drafts, stamped after every English document (the loader orders by `_createdAt`).
for (const docs of Object.values(LOCAL_DOCS)) {
  for (const doc of docs) {
    const enId = `${doc._type}-${doc.slug}`;
    const arId = `${enId}-ar`;
    const { value, missing } = arabicDoc(doc);
    reportMissing(arId, missing);
    arabic.push({ doc: toDocument(value, arId, stamp(), "ar") as Doc, source: value, kind: "doc" });
    if ((PAGE_BUILDER_TYPES as readonly string[]).includes(doc._type)) {
      metadata.push({
        _id: `translation-metadata-${enId}`,
        _type: "translation.metadata",
        schemaTypes: [doc._type],
        translations: [
          // internationalized-array v5 (doc-i18n v6) reads the language from `language`, not `_key`.
          {
            _key: "en",
            _type: "internationalizedArrayReferenceValue",
            language: "en",
            value: { _type: "reference", _ref: enId },
          },
          {
            _key: "ar",
            _type: "internationalizedArrayReferenceValue",
            language: "ar",
            value: { _type: "reference", _ref: arId },
          },
        ],
      });
    }
  }
}
{
  const { value, missing } = arabicNavigation(LOCAL_NAVIGATION);
  reportMissing("navigation-ar", missing);
  arabic.push({
    doc: toDocument(value, "navigation-ar", stamp(), "ar") as Doc,
    source: value,
    kind: "navigation",
  });
}
{
  const { value, missing } = arabicSiteSettings(LOCAL_SITE_SETTINGS);
  reportMissing("siteSettings-ar", missing);
  arabic.push({
    doc: toDocument(value, "siteSettings-ar", stamp(), "ar") as Doc,
    source: value,
    kind: "siteSettings",
  });
}

// Resource library: whole-document translations (EN + AR with the same slug), their
// translation links, and the illustrative case-study drafts (never published).
const library: Built[] = [];
for (const type of LIBRARY_TYPES) {
  const { en, ar } = LOCAL_LIBRARY[type];
  if (en.length !== ar.length) errors.push(`library ${type}: ${en.length} EN vs ${ar.length} AR`);
  for (const doc of en) {
    const enId = `${type}-${doc.slug}`;
    library.push({ doc: toDocument(doc, enId, stamp()) as Doc, source: doc, kind: "library" });
  }
  for (const doc of ar) {
    const enId = `${type}-${doc.slug}`;
    if (!en.some((d) => d.slug === doc.slug)) errors.push(`${enId}-ar: no English document`);
    library.push({
      doc: toDocument(doc, `${enId}-ar`, stamp(), "ar") as Doc,
      source: doc,
      kind: "library",
    });
    metadata.push({
      _id: `translation-metadata-${enId}`,
      _type: "translation.metadata",
      schemaTypes: [type],
      translations: [
        {
          _key: "en",
          _type: "internationalizedArrayReferenceValue",
          language: "en",
          value: { _type: "reference", _ref: enId },
        },
        {
          _key: "ar",
          _type: "internationalizedArrayReferenceValue",
          language: "ar",
          value: { _type: "reference", _ref: `${enId}-ar` },
        },
      ],
    });
  }
}
const libraryMetadataIds = new Set(
  LIBRARY_TYPES.flatMap((t) =>
    LOCAL_LIBRARY[t].en.map((d) => `translation-metadata-${t}-${d.slug}`),
  ),
);
const drafts: Built[] = CASE_STUDY_DRAFTS.map((d) => {
  if (d.status !== "draft" || !d.illustrative)
    errors.push(`${d._id}: drafts must be illustrative drafts`);
  return {
    doc: toDocument(d, `drafts.caseStudy-${d.slug}`, stamp()) as Doc,
    source: d,
    kind: "library",
  };
});

const all = [...english, ...arabic, ...library, ...drafts];
const ids = [...all.map((b) => b.doc._id), ...metadata.map((d) => (d as { _id: string })._id)];
const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
if (dupes.length) errors.push(`duplicate _id: ${dupes.join(", ")}`);

// Studio validation rules, offline. Warnings (e.g. a long meta description) are reported only.
const warnings: string[] = [];
for (const { doc } of all) {
  const r = await validateDocument(schema, doc);
  errors.push(...r.errors);
  warnings.push(...r.warnings);
}

// Round-trip: GROQ projection → normalize → the TS value it came from.
/** Removes what Sanity adds and TS does not carry (`_key`/`_type` on nested objects, bookkeeping). */
function comparable(v: unknown, depth = 0, parentKey = ""): unknown {
  if (Array.isArray(v)) return v.map((x) => comparable(x, depth + 1, parentKey));
  if (!v || typeof v !== "object") return v;
  const out: Record<string, unknown> = {};
  for (const [k, child] of Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) {
    if (["_id", "_createdAt", "language", "translationPending"].includes(k)) continue;
    if (k === "_key" && parentKey !== "sections") continue;
    if (k === "_type" && depth > 0 && parentKey !== "sections") continue;
    if (child === undefined || child === null) continue;
    out[k] = comparable(child, depth + 1, k);
  }
  return out;
}

function project(b: Built): unknown {
  const d = b.doc as Record<string, unknown>;
  if (b.kind === "doc") {
    return toDoc({ ...d, slug: (d.slug as { current: string }).current } as unknown as RawDoc);
  }
  if (b.kind === "library") {
    return toLibraryDoc({
      ...d,
      slug: (d.slug as { current: string }).current,
    } as unknown as RawLibraryDoc);
  }
  if (b.kind === "navigation") {
    const KIND: Record<string, string> = Object.fromEntries(
      Object.entries(FEATURED_TYPES).map(([k, t]) => [t, k]),
    );
    const menus = (d.menus as Record<string, unknown>[]).map((m) => {
      const f = (m.featured as Record<string, unknown>[] | undefined)?.[0];
      return { ...m, featured: f ? { ...f, kind: KIND[f._type as string] } : null };
    });
    return toNavigation({ ...d, menus } as unknown as Parameters<typeof toNavigation>[0]);
  }
  return d;
}

for (const b of all) {
  const got = JSON.stringify(comparable(project(b)));
  const want = JSON.stringify(comparable(b.source));
  if (got !== want) {
    const a = got.split(""),
      w = want.split("");
    const i = a.findIndex((c, k) => c !== w[k]);
    errors.push(
      `${b.doc._id}: round-trip differs at …${got.slice(Math.max(0, i - 60), i + 60)}… vs …${want.slice(Math.max(0, i - 60), i + 60)}…`,
    );
  }
}

for (const [file, ids] of Object.entries(CHANGE_SETS))
  for (const id of ids) {
    if (!english.some((b) => b.doc._id === id)) errors.push(`${file}: no English document ${id}`);
    if (!arabic.some((b) => b.doc._id === arabicIdOf(id)))
      errors.push(`${file}: no Arabic twin ${arabicIdOf(id)}`);
  }

for (const w of warnings) console.warn(`  warning: ${w}`);
if (errors.length) {
  console.error(`Seed failed — ${errors.length} problem(s):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

const ndjson = (docs: Json[]) => `${docs.map((d) => JSON.stringify(d)).join("\n")}\n`;

/** The documents of one change set: English, Arabic twins, translation metadata. */
function changeSet(ids: readonly string[]): Json[] {
  const idOf = (d: unknown) => (d as { _id: string })._id;
  return [
    ...english.filter((b) => ids.includes(b.doc._id)).map((b) => b.doc),
    ...arabic.filter((b) => ids.some((id) => b.doc._id === arabicIdOf(id))).map((b) => b.doc),
    ...metadata.filter((m) => ids.some((id) => idOf(m) === `translation-metadata-${id}`)),
  ];
}
const count = (type: string) => arabic.filter((b) => b.doc._type === type).length;
const summary = `${arabic.length} Arabic documents (${["page", "sport", "solution", "resource", "legal", "navigation", "siteSettings"].map((t) => `${count(t)} ${t}`).join(", ")}) + ${metadata.length} translation.metadata`;

if (CHECK_ONLY) {
  console.log(
    `Seed check passed: ${english.length} English documents, ${summary}, ${library.length} library documents, ${drafts.length} case-study drafts.`,
  );
} else {
  mkdirSync(SEED_DIR, { recursive: true });
  writeFileSync(OUT, ndjson(english.map((b) => b.doc)));
  writeFileSync(
    OUT_EN_REPLACE,
    ndjson(english.filter((b) => REPLACE_EN.has(b.doc._id)).map((b) => b.doc)),
  );
  writeFileSync(
    OUT_AR,
    ndjson([
      ...arabic.map((b) => b.doc),
      ...metadata.filter((m) => !libraryMetadataIds.has((m as { _id: string })._id)),
    ]),
  );
  writeFileSync(
    OUT_LIBRARY,
    ndjson([
      ...library.map((b) => b.doc),
      ...metadata.filter((m) => libraryMetadataIds.has((m as { _id: string })._id)),
    ]),
  );
  writeFileSync(OUT_DRAFTS, ndjson(drafts.map((b) => b.doc)));
  for (const [file, ids] of Object.entries(CHANGE_SETS)) {
    const docs = changeSet(ids);
    writeFileSync(resolve(SEED_DIR, file), ndjson(docs));
    console.log(`Wrote change set ${file}: ${docs.length} documents (${ids.join(", ")} + Arabic)`);
  }
  rmSync(OLD_AR, { force: true });
  console.log(`Wrote ${english.length} documents to ${OUT}`);
  console.log(`Wrote ${REPLACE_EN.size} changed documents to ${OUT_EN_REPLACE}`);
  console.log(`Wrote ${summary} to ${OUT_AR}`);
  console.log(
    `Wrote ${library.length} library documents (EN + AR) + ${libraryMetadataIds.size} translation.metadata to ${OUT_LIBRARY}`,
  );
  console.log(`Wrote ${drafts.length} unpublished case-study drafts to ${OUT_DRAFTS}`);
  console.log(
    `After importing, delete the stale documents: npx sanity documents delete ${STALE_IDS.join(" ")}`,
  );
  console.log("Import (after `npx sanity login` and a backup export), English first — see README.");
}
