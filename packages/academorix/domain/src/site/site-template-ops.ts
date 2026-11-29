import { SITE_LOCALES, type SiteLocale, type SiteText } from "./site";
import { SITE_CORE_LOCALES, siteLimitFor } from "./site-locales";
import type { SiteImage } from "./site-image";
import { siteSafetyProblems, type SiteDocumentV2 } from "./site-v2";
import {
  buildStarterDocument,
  STARTER_DESCRIPTION_MAX,
  STARTER_LAYOUTS,
  STARTER_TEXT_MAX,
  STARTER_WORD_NAMES,
  starterReadiness,
  starterSectionKinds,
  type StarterLayout,
  type StarterNeeds,
  type StarterWordName,
  type StarterWords,
} from "./site-templates";

/*
 * What Ops sees around a starter template beyond its words (sites revamp wave 3h; boards
 * OpsStarterTemplates, "Publish a new version": What changes, the checks; card colours; Import):
 *
 *   - the colour of a template's miniature (a version fact, so it is frozen with the version)
 *   - the draft against the live version: Changed / Added / Updated
 *   - the publish checks the server makes (languages ready, limits, every picture described, the
 *     starting site builds and passes the website's safety check)
 *   - the export file and the check an import goes through
 *
 * Pure: the server, the Ops screens and the tests share it.
 */

// --- the colour of a template's card ------------------------------------------------------------------

/** Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types. */
export type SiteTemplateColour =
  | "green"
  | "orange"
  | "blue"
  | "violet"
  | "rose"
  | "teal"
  | "amber"
  | "graphite";

export const SITE_TEMPLATE_COLOURS = [
  "green",
  "orange",
  "blue",
  "violet",
  "rose",
  "teal",
  "amber",
  "graphite",
] as const satisfies readonly SiteTemplateColour[];

export const isSiteTemplateColour = (v: unknown): v is SiteTemplateColour =>
  typeof v === "string" && (SITE_TEMPLATE_COLOURS as readonly string[]).includes(v);

/** The colour the four first templates start with (a new one starts green). */
export const SITE_TEMPLATE_DEFAULT_COLOURS: Readonly<Record<StarterLayout, SiteTemplateColour>> = {
  one: "green",
  branches: "blue",
  sports: "orange",
  full: "violet",
};

// --- the draft against the live version -----------------------------------------------------------------

/** The texts and facts of one version of a template (what the diff and the checks read). */
export interface TemplateVersionFacts {
  name: SiteText;
  description: SiteText;
  suits: readonly string[];
  layout: StarterLayout;
  needs: StarterNeeds | null;
  colour: SiteTemplateColour;
  words: Partial<StarterWords>;
}

/**
 * One line of "What changes". `changed`: something that was there is different; `added`: a section
 * or a sport it did not have; `updated`: words and names in some languages.
 *
 *   - `layout`            changed: the page structure is another one
 *   - `section`           added: a section kind the live version did not create (`name` = the kind)
 *   - `section_removed`   changed: a section kind it no longer creates
 *   - `suits`             changed or added: the sports it suits (`names` = the ones that differ)
 *   - `needs`             changed: what an academy needs to be offered it
 *   - `colour`            changed: the card colour
 *   - `name`, `description`  updated: in these languages
 *   - `words`             updated: `count` phrases in these languages
 */
export interface TemplateChange {
  kind: "changed" | "added" | "updated";
  what:
    | "layout"
    | "section"
    | "section_removed"
    | "suits"
    | "needs"
    | "colour"
    | "name"
    | "description"
    | "words";
  /** The section kind or sport keys concerned. */
  names?: string[];
  /** The languages whose text differs (`name`, `description`, `words`). */
  locales?: SiteLocale[];
  /** How many phrases differ (`words`). */
  count?: number;
}

const sameText = (a: string | undefined, b: string | undefined): boolean =>
  (a ?? "").trim() === (b ?? "").trim();

function localesDiffering(a: SiteText, b: SiteText): SiteLocale[] {
  return SITE_LOCALES.filter((l) => !sameText(a[l], b[l]));
}

/** What publishing `draft` changes compared with `live` (pure; empty when nothing differs). */
export function templateChanges(
  draft: TemplateVersionFacts,
  live: TemplateVersionFacts | null,
): TemplateChange[] {
  if (!live) return [];
  const out: TemplateChange[] = [];
  if (draft.layout !== live.layout) {
    out.push({ kind: "changed", what: "layout" });
    const before = starterSectionKinds(live.layout);
    const after = starterSectionKinds(draft.layout);
    for (const k of after.filter((x) => !before.includes(x)))
      out.push({ kind: "added", what: "section", names: [k] });
    for (const k of before.filter((x) => !after.includes(x)))
      out.push({ kind: "changed", what: "section_removed", names: [k] });
  }
  const added = draft.suits.filter((s) => !live.suits.includes(s));
  const removed = live.suits.filter((s) => !draft.suits.includes(s));
  if (added.length) out.push({ kind: "added", what: "suits", names: added });
  if (removed.length) out.push({ kind: "changed", what: "suits", names: removed });
  if (JSON.stringify(draft.needs) !== JSON.stringify(live.needs))
    out.push({ kind: "changed", what: "needs" });
  if (draft.colour !== live.colour) out.push({ kind: "changed", what: "colour" });
  const name = localesDiffering(draft.name, live.name);
  if (name.length) out.push({ kind: "updated", what: "name", locales: name });
  const description = localesDiffering(draft.description, live.description);
  if (description.length) out.push({ kind: "updated", what: "description", locales: description });
  const touched = new Set<SiteLocale>();
  let phrases = 0;
  for (const n of STARTER_WORD_NAMES) {
    const differing = localesDiffering(draft.words[n] ?? {}, live.words[n] ?? {});
    if (differing.length) {
      phrases += 1;
      for (const l of differing) touched.add(l);
    }
  }
  if (phrases)
    out.push({
      kind: "updated",
      what: "words",
      locales: SITE_LOCALES.filter((l) => touched.has(l)),
      count: phrases,
    });
  return out;
}

// --- the publish checks the server can make ---------------------------------------------------------------

/**
 * A check the publish drawer lists. `ready` is per language ("English, Arabic and Russian are all
 * ready", or "Russian is missing 14 phrases and 2 section titles": `missing` counts the words and
 * `titles` the name and description). `limits` holds while every text fits its limit.
 */
export type TemplateCheck =
  | {
      check: "language_ready";
      locale: SiteLocale;
      ok: boolean;
      /**
       * An optional language (any of the twelve beyond English, Arabic and Russian): a gap there
       * does not stop publishing, the site falls back to the default language's words.
       */
      optional: boolean;
      /** Words missing (of the 19), and whether the name and the description are. */
      missingWords: number;
      missingTitles: number;
    }
  | { check: "limits"; ok: boolean; names: string[] }
  /**
   * "Every picture has a description": each picture the starting site would carry has a description
   * in each of the three languages. `missing` names the section kind and the language (the board's
   * "The hero picture has no description in Arabic").
   */
  | { check: "pictures_described"; ok: boolean; missing: { section: string; locale: SiteLocale }[] }
  /**
   * "Preview renders": the starting site builds from the version in the three languages and passes
   * the website's own safety check (the editor's check at every save), with a Home page that has
   * sections. This is the check a server can make; how a page looks on a phone, a desktop and in
   * light or dark is the sites app's own rendering, not asserted here. `problems` are the first few
   * things the check found (the document's own messages, never a person's text).
   */
  | { check: "preview"; ok: boolean; problems: string[] };

const isCore = (l: SiteLocale): boolean => (SITE_CORE_LOCALES as readonly string[]).includes(l);

/** A text is over its limit in some language (the limit scales per language: Chinese half, Malayalam 1.4). */
const over = (t: SiteText | undefined, max: number): boolean =>
  SITE_LOCALES.some((l) => [...(t?.[l] ?? "")].length > siteLimitFor(max, l));

/** The starting site a version builds, as the editor would for an academy of two branches (pure). */
export function templateStartingSite(v: TemplateVersionFacts): SiteDocumentV2 {
  const r = starterReadiness({ name: v.name, description: v.description, words: v.words });
  return buildStarterDocument(v.layout, v.words as StarterWords, {
    defaultLocale: "en",
    // English, Arabic and Russian always; any other language only once its text is complete.
    locales: SITE_LOCALES.filter((l) => isCore(l) || r.gaps[l].length === 0),
    preset: "clean",
    mode: "system",
    headline: "Sample headline",
    eyebrow: {},
    branchRefs: ["scp_aaaaaaaa", "scp_bbbbbbbb"],
    email: null,
    phone: null,
    fees: true,
  });
}

/** Every picture a document carries, with the kind of section it sits in (pure). */
export function documentPictures(doc: SiteDocumentV2): { section: string; image: SiteImage }[] {
  const out: { section: string; image: SiteImage }[] = [];
  const add = (section: string, image: SiteImage | null | undefined) => {
    if (image && typeof image === "object") out.push({ section, image });
  };
  for (const p of doc.pages ?? [])
    for (const s of p.sections ?? []) {
      switch (s.kind) {
        case "hero":
        case "text":
        case "video":
        case "social":
          add(s.kind, s.image);
          break;
        case "gallery":
          for (const i of s.items ?? []) add("gallery", i);
          break;
        case "partners":
          for (const it of s.items ?? []) add("partners", it.logo);
          break;
        default:
      }
    }
  return out;
}

/** Pictures with no description in a language the site is written in (pure). */
export function undescribedPictures(
  doc: SiteDocumentV2,
  locales: readonly SiteLocale[] = doc.locales?.length ? doc.locales : SITE_CORE_LOCALES,
): { section: string; locale: SiteLocale }[] {
  const out: { section: string; locale: SiteLocale }[] = [];
  for (const { section, image } of documentPictures(doc))
    for (const locale of locales) if (!image.alt?.[locale]?.trim()) out.push({ section, locale });
  return out;
}
/** The checks of a version (pure): publish is open only while every one is `ok`. */
export function templatePublishChecks(v: TemplateVersionFacts): TemplateCheck[] {
  const r = starterReadiness({ name: v.name, description: v.description, words: v.words });
  const out: TemplateCheck[] = SITE_LOCALES.map((locale) => {
    const gaps = r.gaps[locale];
    const missingTitles = gaps.filter((g) => g === "name" || g === "description").length;
    return {
      check: "language_ready" as const,
      locale,
      ok: gaps.length === 0,
      optional: !isCore(locale),
      missingWords: gaps.length - missingTitles,
      missingTitles,
    };
  });
  const tooLong: string[] = [];
  if (over(v.name, STARTER_TEXT_MAX)) tooLong.push("name");
  if (over(v.description, STARTER_DESCRIPTION_MAX)) tooLong.push("description");
  for (const n of STARTER_WORD_NAMES) if (over(v.words[n], STARTER_TEXT_MAX)) tooLong.push(n);
  out.push({ check: "limits", ok: tooLong.length === 0, names: tooLong });
  const site = templateStartingSite(v);
  const missing = undescribedPictures(site, SITE_CORE_LOCALES);
  out.push({ check: "pictures_described", ok: missing.length === 0, missing });
  const problems = siteSafetyProblems(site);
  const home = site.pages.find((p) => p.path === "/");
  if (!home) problems.push("pages: no Home page");
  else if (!home.sections.length) problems.push("pages[Home]: no sections");
  out.push({ check: "preview", ok: problems.length === 0, problems: problems.slice(0, 5) });
  return out;
}

/** Publish is open while every check is ok; a gap in an optional language is only shown. */
export const templateChecksPass = (checks: readonly TemplateCheck[]): boolean =>
  checks.every((c) => c.ok || (c.check === "language_ready" && c.optional));

// --- export and import ------------------------------------------------------------------------------------------

export const TEMPLATE_EXPORT_FORMAT = "academorix.site-template" as const;
export const TEMPLATE_EXPORT_VERSION = 1 as const;
/** An import file is refused above this size (the file is JSON of a few kilobytes). */
export const TEMPLATE_EXPORT_MAX_BYTES = 200_000;

/** The file Export writes and Import reads: one version of a template, never an academy's data. */
export interface TemplateExportFile {
  format: typeof TEMPLATE_EXPORT_FORMAT;
  formatVersion: typeof TEMPLATE_EXPORT_VERSION;
  name: SiteText;
  description: SiteText;
  suits: string[];
  layout: StarterLayout;
  needs: StarterNeeds | null;
  colour: SiteTemplateColour;
  words: Partial<Record<StarterWordName, SiteText>>;
}

export type TemplateImportProblem =
  | "not_json"
  | "too_large"
  | "wrong_format"
  | "newer_format"
  | "name_missing"
  | "layout_unknown"
  | "suits_invalid"
  | "needs_invalid"
  | "colour_unknown"
  | "words_invalid"
  | "text_too_long";

const isObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

function textOf(v: unknown, max: number): SiteText | null {
  if (v === undefined) return {};
  if (!isObject(v)) return null;
  const out: SiteText = {};
  for (const l of SITE_LOCALES) {
    const t = v[l];
    if (t === undefined) continue;
    if (typeof t !== "string") return null;
    out[l] = t.trim();
    if ([...out[l]!].length > siteLimitFor(max, l)) return null;
  }
  return out;
}

/**
 * An export file as an object, or the first problem with it (pure; the server runs the same
 * check on what a screen sends). Unknown keys are ignored, an unknown word name is a problem
 * (a file from a newer catalogue is not half applied).
 */
export function parseTemplateExport(
  raw: unknown,
): { ok: true; file: TemplateExportFile } | { ok: false; problem: TemplateImportProblem } {
  const bad = (problem: TemplateImportProblem) => ({ ok: false as const, problem });
  if (!isObject(raw) || raw.format !== TEMPLATE_EXPORT_FORMAT) return bad("wrong_format");
  if (typeof raw.formatVersion !== "number" || raw.formatVersion < 1) return bad("wrong_format");
  if (raw.formatVersion > TEMPLATE_EXPORT_VERSION) return bad("newer_format");
  const name = textOf(raw.name, STARTER_TEXT_MAX);
  if (!name) return bad("text_too_long");
  if (!name.en?.trim()) return bad("name_missing");
  const description = textOf(raw.description, STARTER_DESCRIPTION_MAX);
  if (!description) return bad("text_too_long");
  if (
    typeof raw.layout !== "string" ||
    !(STARTER_LAYOUTS as readonly string[]).includes(raw.layout)
  )
    return bad("layout_unknown");
  const suits = raw.suits === undefined ? ["any"] : raw.suits;
  if (
    !Array.isArray(suits) ||
    !suits.length ||
    suits.length > 12 ||
    suits.some((s) => typeof s !== "string" || !/^(any|[a-z_]{2,30})$/.test(s))
  )
    return bad("suits_invalid");
  let needs: StarterNeeds | null = null;
  if (raw.needs !== undefined && raw.needs !== null) {
    const n = raw.needs;
    if (
      !isObject(n) ||
      (n.what !== "branches" && n.what !== "sports") ||
      typeof n.min !== "number" ||
      !Number.isInteger(n.min) ||
      n.min < 1 ||
      n.min > 20
    )
      return bad("needs_invalid");
    needs = { what: n.what, min: n.min };
  }
  const colour = raw.colour === undefined ? "green" : raw.colour;
  if (!isSiteTemplateColour(colour)) return bad("colour_unknown");
  const words: Partial<Record<StarterWordName, SiteText>> = {};
  if (raw.words !== undefined) {
    if (!isObject(raw.words)) return bad("words_invalid");
    for (const [n, t] of Object.entries(raw.words)) {
      if (!(STARTER_WORD_NAMES as readonly string[]).includes(n)) return bad("words_invalid");
      const text = textOf(t, STARTER_TEXT_MAX);
      if (!text) return bad("text_too_long");
      words[n as StarterWordName] = text;
    }
  }
  return {
    ok: true,
    file: {
      format: TEMPLATE_EXPORT_FORMAT,
      formatVersion: TEMPLATE_EXPORT_VERSION,
      name,
      description,
      suits: [...new Set(suits as string[])],
      layout: raw.layout as StarterLayout,
      needs,
      colour,
      words,
    },
  };
}

/** The text of an export file read from disk: the problem or the file. */
export function parseTemplateExportText(text: string): ReturnType<typeof parseTemplateExport> {
  if (text.length > TEMPLATE_EXPORT_MAX_BYTES) return { ok: false, problem: "too_large" };
  try {
    return parseTemplateExport(JSON.parse(text));
  } catch {
    return { ok: false, problem: "not_json" };
  }
}
