/*
 * The page builder's coverage matrix, machine-readable (sites revamp, test wave 15, "w15-sections").
 *
 * One row per thing the owner asked about: every section kind (25), every page of the starter
 * layouts, every language (15). The e2e journey `sites-revamp-08-matrix-sections.spec.ts` reads its
 * rows to know what to drive; `apps/academorix/console/scripts/__tests__/website-matrix.test.mjs` (the gate) fails when
 * this file and the code disagree: a kind with no renderer, no editor form, no library card, no
 * seeded example or no row here; a page or a language the domain lists that has no row.
 *
 * Pure data and no imports: the gate loads it with Node's type stripping.
 */

export type KindSource =
  /** Static: the section's own fields carry everything the public sees. */
  | "own"
  /** Data driven: the public sees records of the academy's backend (the "records" row says which). */
  | "records";

export interface KindRow {
  kind: string;
  source: KindSource;
  /** The library card's group (`section-library.tsx`), or "embed" / "form" for the extras. */
  library: "start" | "about" | "live" | "touch" | "media" | "embed" | "form";
  /** The public renderer: a file of `apps/sites/renderer/src/components/site/sections/`. */
  renderer: string;
  /** The editor's form: where `KindFields` hands the kind's fields (a component, or "inline"). */
  editor: string;
  /**
   * The seeded or fixture example: a source file that holds a section of this kind for a demo
   * academy (the world the dev seed loads), by path from the repo root.
   */
  seed: string;
  /**
   * The field the journey edits through the real panel: the label of the textbox in the end panel
   * (a regular expression source, matched against the accessible name), and the sentence the public
   * page then shows (`{stamp}` is replaced by the run's stamp).
   */
  field: string;
  /** Where the changed words appear on the public page. */
  landmark: "heading" | "text" | "link" | "button";
  /**
   * Data driven kinds: the owner's record the public follows without a republish (the endpoint the
   * journey calls as the academy's owner), or "doc" when the section's own document is the record.
   */
  records?: { endpoint: string; changes: string; live: boolean };
  /** The empty state the public draws with no records, or "leaves the section out" on Home. */
  empty?: string;
}

const SEED = "services/platform/service-kit/seed/site-content-elite.ts";

export const KINDS: readonly KindRow[] = [
  {
    kind: "hero",
    source: "own",
    library: "start",
    renderer: "hero.tsx",
    editor: "inline",
    seed: SEED,
    field: "^Title",
    landmark: "heading",
  },
  {
    kind: "text",
    source: "own",
    library: "about",
    renderer: "text.tsx",
    editor: "inline",
    seed: SEED,
    field: "^Title",
    landmark: "heading",
  },
  {
    kind: "features",
    source: "own",
    library: "about",
    renderer: "features.tsx",
    editor: "inline",
    seed: SEED,
    field: "^Title",
    landmark: "heading",
  },
  {
    kind: "numbers",
    source: "own",
    library: "about",
    renderer: "numbers.tsx",
    editor: "inline",
    seed: SEED,
    field: "^Number",
    landmark: "text",
  },
  {
    kind: "faq",
    source: "own",
    library: "touch",
    renderer: "faq.tsx",
    editor: "inline",
    seed: SEED,
    field: "^Title",
    landmark: "heading",
  },
  {
    kind: "cta",
    source: "own",
    library: "start",
    renderer: "cta.tsx",
    editor: "inline",
    seed: SEED,
    field: "^Title",
    landmark: "heading",
  },
  {
    kind: "contact",
    source: "own",
    library: "touch",
    renderer: "contact.tsx",
    editor: "inline",
    seed: SEED,
    field: "^Title",
    landmark: "heading",
  },
  {
    kind: "events",
    source: "records",
    library: "live",
    renderer: "events.tsx",
    editor: "inline",
    seed: SEED,
    field: "^Title",
    landmark: "heading",
    records: {
      endpoint: "PUT /marketing/site/v2",
      changes: "an event's title in the document",
      live: false,
    },
    empty: "no events: the section says nothing is planned",
  },
  {
    kind: "programmes",
    source: "records",
    library: "live",
    renderer: "programmes.tsx",
    editor: "LiveFields",
    seed: SEED,
    field: "^Title",
    landmark: "heading",
    records: { endpoint: "PATCH /structure team", changes: "a chosen group's ages", live: true },
    empty: "new groups are coming (Home leaves the section out)",
  },
  {
    kind: "schedule",
    source: "records",
    library: "live",
    renderer: "schedule.tsx",
    editor: "LiveFields",
    seed: SEED,
    field: "^Title",
    landmark: "heading",
    records: { endpoint: "scheduling session", changes: "a session's time", live: true },
    empty: "nothing scheduled this week",
  },
  {
    kind: "trials",
    source: "records",
    library: "live",
    renderer: "trials.tsx",
    editor: "LiveFields",
    seed: SEED,
    field: "^Title",
    landmark: "heading",
    records: { endpoint: "scheduling trial session", changes: "a trial's places", live: true },
    empty: "no trial dates: the section says new dates are coming",
  },
  {
    kind: "fees",
    source: "records",
    library: "live",
    renderer: "fees.tsx",
    editor: "LiveFields",
    seed: SEED,
    field: "^Title",
    landmark: "heading",
    records: { endpoint: "commerce plan", changes: "a plan's price", live: true },
    empty: "ask us about fees",
  },
  {
    kind: "branches",
    source: "records",
    library: "live",
    renderer: "branches.tsx",
    editor: "LiveFields",
    seed: SEED,
    field: "^Title",
    landmark: "heading",
    records: { endpoint: "PATCH /tenancy scope node", changes: "a branch's address", live: true },
    empty: "no branches chosen",
  },
  {
    kind: "gallery",
    source: "records",
    library: "media",
    renderer: "gallery.tsx",
    editor: "inline",
    seed: SEED,
    field: "^Title",
    landmark: "heading",
    records: {
      endpoint: "PATCH /marketing/site/v2/images/:key",
      changes: "a picture's public state",
      live: true,
    },
    empty: "no pictures: the section is left out",
  },
  {
    kind: "quotes",
    source: "own",
    library: "about",
    renderer: "quotes.tsx",
    editor: "QuotesFields",
    seed: SEED,
    field: "^Title",
    landmark: "heading",
  },
  {
    kind: "coaches",
    source: "records",
    library: "about",
    renderer: "coaches.tsx",
    editor: "LiveFields",
    seed: SEED,
    field: "^Title",
    landmark: "heading",
    records: { endpoint: "people staff", changes: "a coach's approved profile", live: true },
    empty: "no coaches chosen",
  },
  {
    kind: "news",
    source: "records",
    library: "media",
    renderer: "news.tsx",
    editor: "NewsFields",
    seed: SEED,
    field: "^Title",
    landmark: "heading",
    records: { endpoint: "POST /marketing/site/v2/news", changes: "a published post", live: true },
    empty: "no posts yet",
  },
  {
    kind: "results",
    source: "records",
    library: "live",
    renderer: "results.tsx",
    editor: "ResultsFields",
    seed: SEED,
    field: "^Title",
    landmark: "heading",
    records: { endpoint: "competition site results", changes: "a published result", live: true },
    empty: "no results yet",
  },
  {
    kind: "video",
    source: "own",
    library: "embed",
    renderer: "video.tsx",
    editor: "VideoFields",
    seed: SEED,
    field: "^Title",
    landmark: "heading",
  },
  {
    kind: "social",
    source: "own",
    library: "embed",
    renderer: "social.tsx",
    editor: "SocialFields",
    seed: SEED,
    field: "^Title",
    landmark: "heading",
  },
  {
    kind: "download",
    source: "own",
    library: "embed",
    renderer: "download.tsx",
    editor: "DownloadFields",
    seed: SEED,
    field: "^Title",
    landmark: "heading",
  },
  {
    kind: "map",
    source: "records",
    library: "embed",
    renderer: "map.tsx",
    editor: "MapFields",
    seed: SEED,
    field: "^Title",
    landmark: "heading",
    records: {
      endpoint: "PUT /marketing/site/v2",
      changes: "the place line in the document",
      live: false,
    },
    empty: "a map with no link says so",
  },
  {
    kind: "openday",
    source: "records",
    library: "start",
    renderer: "openday.tsx",
    editor: "OpenDayFields",
    seed: SEED,
    field: "^Title",
    landmark: "heading",
    records: {
      endpoint: "PUT /marketing/site/v2",
      changes: "the day in the document",
      live: false,
    },
    empty: "the day after, the banner is gone",
  },
  {
    kind: "partners",
    source: "records",
    library: "about",
    renderer: "partners.tsx",
    editor: "PartnersFields",
    seed: SEED,
    field: "^Title",
    landmark: "heading",
    records: {
      endpoint: "PUT /marketing/site/v2",
      changes: "a partner's name in the document",
      live: false,
    },
    empty: "no partners: the section is left out",
  },
  {
    kind: "form",
    source: "own",
    library: "form",
    renderer: "form.tsx",
    editor: "FormFields",
    seed: SEED,
    field: "^Title",
    landmark: "heading",
  },
  {
    kind: "app",
    source: "own",
    library: "touch",
    renderer: "app.tsx",
    editor: "AppFields",
    seed: SEED,
    field: "^Title",
    landmark: "heading",
  },
];

/**
 * The pages the domain's starter layouts make (`buildStarterDocument`, layout "full"), each with the
 * section kinds the starter puts on it and whether the public site draws it from the document.
 * The gate rebuilds the "full" layout from the domain and fails on any path missing here.
 */
export interface PageRow {
  path: string;
  /** A policy page (one text section, the platform's policy text). */
  policy?: true;
}

export const PAGES: readonly PageRow[] = [
  { path: "/" },
  { path: "/programmes" },
  { path: "/timetable" },
  { path: "/branches" },
  { path: "/trial" },
  { path: "/contact" },
  { path: "/coaches" },
  { path: "/fees" },
  { path: "/events" },
  { path: "/news" },
  { path: "/about" },
  { path: "/privacy", policy: true },
  { path: "/terms", policy: true },
  { path: "/refunds", policy: true },
  { path: "/safeguarding", policy: true },
];

/**
 * The fifteen languages, in the owner's order. `dir` is what the public page and the editor's
 * language chooser show; `chooser` is the native name the public language chooser writes.
 */
export interface LanguageRow {
  code: string;
  dir: "ltr" | "rtl";
  chooser: string;
}

export const LANGUAGES: readonly LanguageRow[] = [
  { code: "en", dir: "ltr", chooser: "English" },
  { code: "ar", dir: "rtl", chooser: "العربية" },
  { code: "hi", dir: "ltr", chooser: "हिन्दी" },
  { code: "ur", dir: "rtl", chooser: "اردو" },
  { code: "bn", dir: "ltr", chooser: "বাংলা" },
  { code: "ml", dir: "ltr", chooser: "മലയാളം" },
  { code: "fil", dir: "ltr", chooser: "Filipino" },
  { code: "fa", dir: "rtl", chooser: "فارسی" },
  { code: "ru", dir: "ltr", chooser: "Русский" },
  { code: "zh-Hans", dir: "ltr", chooser: "简体中文" },
  { code: "fr", dir: "ltr", chooser: "Français" },
  { code: "es", dir: "ltr", chooser: "Español" },
  { code: "pt-BR", dir: "ltr", chooser: "Português" },
  { code: "de", dir: "ltr", chooser: "Deutsch" },
  { code: "tr", dir: "ltr", chooser: "Türkçe" },
];
