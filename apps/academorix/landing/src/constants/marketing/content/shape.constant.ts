/**
 * The shape guard of the content loader (`./index.ts`). Pure: no I/O, no component imports.
 *
 * Until the redesigned seed is imported, the Sanity dataset holds page-builder documents in the
 * OLD shape (a home page of `personaHero` / `safetyHighlight`, a safety page of `safetyTracker`
 * …). The landing's section registry no longer draws those types, so such a document would render
 * blank. A dataset document is therefore used only when `isRenderableDoc` says the landing can
 * draw it; otherwise the loader serves the snapshot document of the same type and slug, as it does
 * for a document the dataset lacks. Documents already in the new shape are untouched.
 */
import { RENDERABLE_SECTION_TYPE_LIST } from "./renderable-sections.constant";

/**
 * Every section `_type` the landing can draw. Generated from the registry's source
 * (`scripts/gen-section-types.mjs`), checked for drift by `scripts/__tests__/content-shape-guard.test.mjs`.
 */
export const RENDERABLE_SECTION_TYPES: ReadonlySet<string> = new Set(RENDERABLE_SECTION_TYPE_LIST);

/** The minimal document shape the guard reads. */
export interface ShapeDoc {
  slug?: string;
  sections?: readonly { _type: string }[] | null;
}

/**
 * Section fields the redesign added that the landing needs to draw the section in full. An older
 * dataset copy of such a section without them would render half a page (ACA-2344: a `demoBooking`
 * with no `booking` drew the intro only, with no request form), so it is not drawable. A dotted
 * name is a field inside a field: the store home's search words of wave a3 (ACA-2603: "Try",
 * "Works with {name}", "Uses {name}") are missing from a copy imported before them, and the search
 * band would draw an empty label and a line with no words.
 */
const REQUIRED_FIELDS: Readonly<Record<string, readonly string[]>> = {
  demoBooking: ["booking"],
  appsStoreHome: ["search.try", "search.worksWith", "search.uses"],
};

/** The value at a dotted field name of a section, or undefined when a step is missing. */
function fieldAt(section: object, name: string): unknown {
  let at: unknown = section;
  for (const key of name.split(".")) {
    if (typeof at !== "object" || at === null) return undefined;
    at = Reflect.get(at, key);
  }
  return at;
}

/** True when a section lacks a field the redesign needs (see `REQUIRED_FIELDS`). */
function missesRequiredField(section: { _type: string }): boolean {
  const need = REQUIRED_FIELDS[section._type];
  if (!need) return false;
  return need.some((name) => fieldAt(section, name) == null);
}

/** The section `_type`s of `doc` the landing cannot draw (empty when it can draw them all). */
export function unknownSectionTypes(doc: ShapeDoc): string[] {
  const unknown = new Set<string>();
  for (const s of doc.sections ?? [])
    if (!RENDERABLE_SECTION_TYPES.has(s._type)) unknown.add(s._type);
  return [...unknown];
}

/**
 * True when the dataset document `doc` (of page-builder type `type`: page, sport, solution,
 * resource, legal) can be served:
 *   1. every section `_type` is one the landing can draw; and
 *   2. when `redesign` (the snapshot's own redesign document for the same type and slug) is given,
 *      the page opens with the same section type as it. Every redesign page opens with its own hero;
 *      an old page built only from shared types (`hero`, `linkGrid`, `pricingPlans` …) passes rule 1
 *      but is not the redesign's structure; and
 *   3. no section lacks a field the redesign needs to draw it (`REQUIRED_FIELDS`).
 */
export function isRenderableDoc(doc: ShapeDoc, type: string, redesign?: ShapeDoc | null): boolean {
  void type;
  if (unknownSectionTypes(doc).length > 0) return false;
  if ((doc.sections ?? []).some(missesRequiredField)) return false;
  const first = redesign?.sections?.[0]?._type;
  return !first || doc.sections?.[0]?._type === first;
}

const warned = new Set<string>();

/** Logs once per `type/slug` (value-free): the dataset document is in the old shape. */
export function warnOldShape(type: string, slug: string): void {
  const key = `${type}/${slug}`;
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(
    `[content] dataset document ${key} has sections this landing cannot draw; serving the snapshot until the seed is imported`,
  );
}
