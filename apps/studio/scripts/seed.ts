/**
 * Seed: converts the landing's typed content (`apps/web/lib/marketing/content`) into Sanity
 * documents and writes two files for `sanity dataset import`. It never talks to the dataset.
 *
 * - `seed/landing.ndjson`    — every English document (`language: "en"`);
 * - `seed/landing-ar.ndjson` — Arabic stubs from `content/ar.ts` (home, pricing, safety, AI with
 *   Arabic headings, marked `translationPending`; `navigation-ar`; `siteSettings-ar`) plus the
 *   `translation.metadata` documents that link each stub to its English original for
 *   `@sanity/document-internationalization`. Import it after the English file.
 *
 *   pnpm --filter @academorix/studio seed
 *   cd apps/studio && npx sanity dataset import seed/landing.ndjson production --missing
 *   cd apps/studio && npx sanity dataset import seed/landing-ar.ndjson production --missing
 *
 * Runs under `jiti`, not `sanity exec`: from Sanity v6 `sanity exec` loads scripts through Vite's
 * SSR module runner, which rejects named imports from CommonJS packages (`rrule`, reached via the
 * landing's local content → @academorix/domain). The script needs no Studio context — only the
 * schema and the local content — so plain Node + jiti is enough.
 *
 * The conversion is driven by the compiled Studio schema, so it doubles as a conformance
 * check: a TS field the schema does not declare, a value outside an option list, or a
 * duplicate `_key` fails the run instead of producing a document the Studio cannot edit.
 *
 * Deterministic output: `_id` is `<type>-<slug>` (dot-free — ids with dots are private in
 * Sanity), singletons are `<type>-en`, and every generated `_key` is a hash of its path.
 */
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { createSchema, type SchemaType } from "sanity";

import {
  AR_PAGES,
  AR_SITE_SETTINGS,
  translateDoc,
  translateNavigation,
} from "../../web/lib/marketing/content/ar";
import {
  LOCAL_DOCS,
  LOCAL_NAVIGATION,
  LOCAL_SITE_SETTINGS,
} from "../../web/lib/marketing/content/local";
import { schemaTypes } from "../schemaTypes";

const LANGUAGE = "en";
const OUT = resolve(import.meta.dirname, "..", "seed", "landing.ndjson");
const OUT_AR = resolve(import.meta.dirname, "..", "seed", "landing-ar.ndjson");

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

const documents: Json[] = [];
for (const docs of Object.values(LOCAL_DOCS)) {
  for (const doc of docs) documents.push(toDocument(doc, `${doc._type}-${doc.slug}`, stamp()));
}
documents.push(toDocument(LOCAL_NAVIGATION, `navigation-${LANGUAGE}`, stamp()));
documents.push(toDocument(LOCAL_SITE_SETTINGS, `siteSettings-${LANGUAGE}`, stamp()));

// Arabic stubs + translation metadata (document-internationalization's link document).
const arabic: Json[] = [];
for (const [slug, translation] of Object.entries(AR_PAGES)) {
  const en = LOCAL_DOCS.page.find((d) => d.slug === slug);
  if (!en) {
    errors.push(`content/ar.ts: no English page "${slug}"`);
    continue;
  }
  for (const key of Object.keys(translation.sections)) {
    if (!en.sections.some((s) => s._key === key))
      errors.push(`content/ar.ts: ${slug} has no section "${key}"`);
  }
  const enId = `page-${slug}`;
  const arId = `${enId}-ar`;
  arabic.push(toDocument(translateDoc(en, translation), arId, stamp(), "ar"));
  arabic.push({
    _id: `translation-metadata-${enId}`,
    _type: "translation.metadata",
    schemaTypes: ["page"],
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
arabic.push(toDocument(translateNavigation(LOCAL_NAVIGATION), "navigation-ar", stamp(), "ar"));
arabic.push(
  toDocument({ ...LOCAL_SITE_SETTINGS, ...AR_SITE_SETTINGS }, "siteSettings-ar", stamp(), "ar"),
);

const ids = [...documents, ...arabic].map((d) => (d as { _id: string })._id);
const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
if (dupes.length) errors.push(`duplicate _id: ${dupes.join(", ")}`);

if (errors.length) {
  console.error(
    `Seed failed — ${errors.length} problem(s) between the TS content and the Sanity schema:`,
  );
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

const ndjson = (docs: Json[]) => `${docs.map((d) => JSON.stringify(d)).join("\n")}\n`;
mkdirSync(resolve(OUT, ".."), { recursive: true });
writeFileSync(OUT, ndjson(documents));
writeFileSync(OUT_AR, ndjson(arabic));
console.log(`Wrote ${documents.length} documents to ${OUT}`);
console.log(`Wrote ${arabic.length} documents to ${OUT_AR}`);
console.log("Import (after `npx sanity login`), English first:");
console.log("  npx sanity dataset import seed/landing.ndjson production --missing");
console.log("  npx sanity dataset import seed/landing-ar.ndjson production --missing");
