// Academorix file contract:
// Purpose: The wire types of the content bridge (Ops > Website > Pages, Structure, Redirects, Activity).
// Boundary: what content-wire declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

/*
 * The wire types of the content bridge (Ops > Website > Pages, Structure, Redirects, Activity).
 * Encore's parser reads these: explicit interfaces and plain unions only (no `(typeof X)[number]`,
 * no `ReturnType<...>`). The contract the clients use is `packages/academorix/api/src/website-content.ts`.
 */

/**
 * The site languages (fifteen, `locales.ts`; the id is the URL prefix and the content engine's `language`).
 * Page-level status covers all of them; header button labels keep en / ar / ru (`HeaderLabels`).
 */
export type ContentLocale =
  | "en"
  | "ar"
  | "hi"
  | "ur"
  | "bn"
  | "ml"
  | "fil"
  | "fa"
  | "ru"
  | "zh-hans"
  | "fr"
  | "es"
  | "pt-br"
  | "de"
  | "tr";
/** One language of a page: live, a draft waiting (or never published), or not written. */
export type LocaleStatus = "published" | "draft" | "missing";
/** Where the page stands as a whole, in the order the list reads: scheduled, then waiting changes... */
export type PageStatus = "published" | "changes" | "draft" | "missing_language" | "scheduled";
/** `page` is the page-builder family: page, sport, solution, resource, legal. */
export type ContentDocType = "page" | "sport" | "solution" | "resource" | "legal";
export type PageKind =
  | "landing"
  | "pricing"
  | "product"
  | "trust"
  | "sport"
  | "solution"
  | "enterprise"
  | "legal"
  | "resources"
  | "company"
  | "other";

export interface ContentAuthor {
  /** The content engine's user id (not an Ops operator id). */
  id: string;
  /** Null when the engine did not say. */
  name: string | null;
}

export type PageLanguages = Record<ContentLocale, LocaleStatus>;

export interface WebsitePageRow {
  /** `<docType>:<slug>`. */
  key: string;
  docType: ContentDocType;
  slug: string;
  /** The public address, e.g. `/pricing` (`/` for the home page). */
  address: string;
  title: string;
  kind: PageKind;
  languages: PageLanguages;
  /** Languages with no document at all (visitors there read English). */
  missingLocales: ContentLocale[];
  /** Languages with changes waiting (a draft that differs from, or has no, live copy). */
  draftLocales: ContentLocale[];
  status: PageStatus;
  /** An ISO instant when `status` is `scheduled`. */
  scheduledFor: string | null;
  lastEditedAt: string | null;
  lastEditedBy: ContentAuthor | null;
  /** The words are approved by legal: shown as a note, edited like any other page. */
  legal: boolean;
  /** Opens the document in the editor (new tab). */
  editUrl: string;
}

export interface WebsitePageCounts {
  all: number;
  /** Pages with changes waiting. */
  changes: number;
  missingLanguage: number;
  scheduled: number;
  /** Pages that were never published (a draft only). */
  drafts: number;
}

export interface WebsitePagesList {
  pages: WebsitePageRow[];
  /** After the type, language, status, editor and search filters. */
  total: number;
  /** Over every page (the tabs). */
  counts: WebsitePageCounts;
  /** Types present, for the filter. */
  types: PageKind[];
  /** Page numbers: `limit` (default 50) and `cursor` (the offset, as a string). */
  next: string | null;
  canEdit: boolean;
  /** `sanity` live, `fake` the local stand-in (tests, local work, previews). */
  source: "sanity" | "fake";
  /** The landing's origin, for the preview. */
  previewOrigin: string;
}

export type SectionChange = "none" | "changed" | "added" | "removed";

export interface WebsiteSectionRow {
  /** 1-based position. */
  index: number;
  key: string;
  type: string;
  /** Its own headline when it has one, else the type. */
  label: string;
  languages: PageLanguages;
  /** What the English draft changes in this section. */
  change: SectionChange;
  /** Which languages have a draft that touches this section. */
  draftLocales: ContentLocale[];
  /** The section's words come from somewhere else: `price_book`, `promotions`, or null. */
  source: "price_book" | "promotions" | null;
}

export type VersionAction = "published" | "draft_saved" | "restored" | "draft_discarded" | "other";

export interface WebsitePageVersion {
  /** The content engine's transaction id: pass it to restore. */
  revision: string;
  locale: ContentLocale;
  action: VersionAction;
  /** Top-level fields the change touched (names only). */
  fields: string[];
  at: string;
  by: ContentAuthor | null;
  /** A running number over the published versions of this page and language; null for other entries. */
  version: number | null;
  /** The live copy can be restored as a new draft. */
  restorable: boolean;
}

export interface WebsiteCheck {
  /** `links`, `required`, `languages`, `prices`. */
  id: "links" | "required" | "languages" | "prices";
  ok: boolean;
  /** Blocks the publish (a failing `languages` only informs). */
  blocking: boolean;
  /** Every failure, with the section and the fix. */
  problems: WebsiteCheckProblem[];
}

export interface WebsiteCheckProblem {
  locale: ContentLocale | null;
  sectionKey: string | null;
  sectionLabel: string | null;
  /** Machine code: `broken_link`, `missing_field`, `section_mismatch`, `typed_price`. */
  code: "broken_link" | "missing_field" | "section_mismatch" | "typed_price";
  /** The link address or the field name. */
  subject: string;
}

export interface WebsiteChangeSummary {
  locale: ContentLocale;
  sectionKey: string | null;
  sectionLabel: string | null;
  change: "changed" | "added" | "removed" | "document";
  /** Words that differ (0 for a removed section). */
  words: number;
}

export interface WebsitePublishPreview {
  docType: ContentDocType;
  slug: string;
  /** The languages that would go live (those with a draft, narrowed by the request). */
  locales: ContentLocale[];
  changes: WebsiteChangeSummary[];
  checks: WebsiteCheck[];
  /** False while a blocking check fails or there is nothing to publish. */
  canPublish: boolean;
  /** Languages that stay as they are. */
  unchanged: ContentLocale[];
}

export interface WebsitePageDetail {
  page: WebsitePageRow;
  sections: WebsiteSectionRow[];
  history: WebsitePageVersion[];
  publish: WebsitePublishPreview;
  /** Words the page cannot show: the listed languages read English. */
  visitorsSeeEnglish: ContentLocale[];
  /** For the preview pane: `<origin><path>` per language. */
  previewOrigin: string;
  previewPaths: PageLanguagesPaths;
  canEdit: boolean;
  source: "sanity" | "fake";
}

export type PageLanguagesPaths = Record<ContentLocale, string>;

export interface WebsitePublishResult {
  page: WebsitePageRow;
  published: ContentLocale[];
  /** What changed, as the preview said. */
  changes: WebsiteChangeSummary[];
}

export interface WebsiteScheduleResult {
  page: WebsitePageRow;
  scheduledFor: string | null;
}

// --- structure ---------------------------------------------------------------------------------

export interface StructureTopic {
  label: string;
  /** The anchor on the same page (`#id` without the hash). */
  id: string | null;
  /** Another page, instead of an anchor. */
  href: string | null;
  coming: boolean;
}

export interface StructureHeaderCta {
  /** The button's words per language (null where the language has none). */
  labels: HeaderLabels;
  /** Where it goes (the same in every language). */
  href: string | null;
}

export interface HeaderLabels {
  en: string | null;
  ar: string | null;
  ru: string | null;
}

export interface StructurePage {
  href: string;
  name: string;
  /** Has a product bar entry. */
  hasBar: boolean;
  topics: StructureTopic[];
  /** The neighbours in the menu group's order; null at the ends. */
  previous: string | null;
  next: string | null;
  headerCta: StructureHeaderCta | null;
  /** Links on the page's own bar and header button that were checked, and how many reach nothing. */
  links: number;
  brokenLinks: number;
}

export interface StructureGroup {
  key: string;
  label: string;
  /** A menu with a panel, or a single link with no menu. */
  kind: "menu" | "single";
  pages: StructurePage[];
}

export type StructureProblemCode = "broken_link";
export type StructureWarningCode = "no_product_bar";

export interface StructureProblem {
  code: StructureProblemCode;
  /** Where the link sits: `menu:sports`, `footer`, `bar:/product/schedule`, `cta`... */
  where: string;
  /** The label of the item that holds it, when it has one. */
  label: string | null;
  href: string;
  blocking: boolean;
}

export interface StructureWarning {
  code: StructureWarningCode;
  href: string;
  name: string;
}

export interface StructureChange {
  kind:
    | "moved"
    | "topic_added"
    | "topic_removed"
    | "topic_changed"
    | "header_changed"
    | "bar_added";
  href: string;
  /** The topic label, the new neighbour or the language, as the kind says. */
  detail: string | null;
}

export interface StructureLinkCheck {
  checkedAt: string;
  links: number;
  problems: StructureProblem[];
  warnings: StructureWarning[];
}

export interface WebsiteStructure {
  locale: ContentLocale;
  groups: StructureGroup[];
  /** A draft of the navigation exists (waiting to be published). */
  hasDraft: boolean;
  changes: StructureChange[];
  check: StructureLinkCheck;
  /** When the navigation was last published, from the content engine, and by whom if known. */
  publishedAt: string | null;
  publishedBy: ContentAuthor | null;
  canEdit: boolean;
  source: "sanity" | "fake";
}

/** One edit of the structure draft. `op` says which fields apply. */
export interface StructureEdit {
  op: "set_topics" | "set_header_cta" | "move" | "start_bar" | "copy_bar";
  /** The page the edit is about. */
  href: string;
  /** set_topics: the whole list (English; other languages draw their words from the dictionary). */
  topics?: StructureTopic[];
  /** set_header_cta: words per language (a null clears that language) and the target. */
  labels?: HeaderLabels;
  goesTo?: string | null;
  /** move: the menu key and the page it follows (null = first). */
  menu?: string;
  after?: string | null;
  /** copy_bar: the page whose bar is copied. */
  from?: string;
}

export interface WebsiteStructureSaved {
  structure: WebsiteStructure;
}

export interface WebsiteStructurePublished {
  published: ContentLocale[];
  linksChecked: number;
  changes: StructureChange[];
  structure: WebsiteStructure;
}

// --- redirects ---------------------------------------------------------------------------------

export type RedirectCheckState = "clean" | "chain" | "target_not_published" | "loop";

export interface RedirectCheck {
  state: RedirectCheckState;
  /** Number of hops to the end (1 = direct). */
  hops: number;
  /** The path where the chain ends. */
  finalTarget: string | null;
  /** For a chain: point the first redirect straight at the end. */
  suggestedTo: string | null;
  /** For a loop: the paths round the circle, starting and ending at the same one. */
  loopPath: string[];
}

export interface WebsiteRedirect {
  id: string;
  from: string;
  to: string;
  status: 301 | 302;
  kind: "permanent" | "temporary";
  /** Also applies under every language prefix (/ar, /hi, /ru ...). */
  locales: boolean;
  hits30d: number;
  /** An Ops operator id; null = from the site's own configuration. */
  addedBy: string | null;
  addedAt: string;
  updatedAt: string;
  check: RedirectCheck;
}

export interface WebsiteRedirectCounts {
  all: number;
  problems: number;
  permanent: number;
  temporary: number;
  chains: number;
  notPublished: number;
  loops: number;
}

export interface WebsiteRedirectsList {
  redirects: WebsiteRedirect[];
  counts: WebsiteRedirectCounts;
  total: number;
  next: string | null;
  canEdit: boolean;
}

export interface WebsiteRedirectLiveCheck {
  /** Both paths are acceptable site paths. */
  valid: boolean;
  /** Plain reasons the paths are not acceptable (codes: `from_invalid`, `to_invalid`, `same`). */
  invalid: string[];
  /** The save is blocked: a loop, a repeat of an existing `from`, or an invalid path. */
  blocked: boolean;
  loop: boolean;
  loopPath: string[];
  chain: boolean;
  hops: number;
  finalTarget: string | null;
  suggestedTo: string | null;
  targetPublished: boolean;
  /** Another redirect already starts at `from`. */
  duplicateOf: WebsiteRedirectRef | null;
  /** The redirect that already points at `from`, when `to` would loop back to it. */
  closesLoopWith: WebsiteRedirectRef | null;
}

export interface WebsiteRedirectRef {
  id: string;
  from: string;
  to: string;
}

export type ImportRowState = "ready" | "exists" | "loop" | "invalid" | "repeated_in_file";

export interface WebsiteRedirectImportRow {
  line: number;
  from: string;
  to: string;
  kind: "permanent" | "temporary";
  state: ImportRowState;
}

export interface WebsiteRedirectImportPreview {
  rows: WebsiteRedirectImportRow[];
  ready: number;
  exists: number;
  loops: number;
  invalid: number;
  repeated: number;
  /** Rows above the limit (500) are not read. */
  truncated: boolean;
}

export interface WebsiteRedirectImportResult {
  added: number;
  skipped: number;
  loops: number;
  invalid: number;
}

/** The document the landing edge reads (`GET /website/public/redirects`). */
export interface RedirectRule {
  from: string;
  to: string;
  status: 301 | 302;
  /** Also applies under every language prefix (/ar, /hi, /ru ...). */
  locales: boolean;
}

export interface PublicRedirects {
  /** Bumped with every change (the number of the newest change), so the edge can tell when to reload. */
  version: string;
  generatedAt: string;
  rules: RedirectRule[];
  /** `public, max-age=60`. */
  cacheControl: string;
}

// --- activity ----------------------------------------------------------------------------------

export type ActivityType =
  | "page"
  | "promotion"
  | "status"
  | "provider"
  | "price"
  | "structure"
  | "redirect";

export interface WebsiteActivityEntry {
  id: string;
  at: string;
  type: ActivityType;
  /** What happened, as the history recorded it: `publish`, `schedule`, `approve`, `set`... */
  action: string;
  /** The address, key or name it is about (`/pricing`, `founding_announcement`, `/football`). */
  subject: string;
  from: string | null;
  to: string | null;
  /** Field names only, never words. */
  fields: string[];
  version: number | null;
  reason: string | null;
  /** An Ops operator id (the screen names it from the roster); null when the content engine did it. */
  actorUserId: string | null;
  /** Set for a change made in the content engine. */
  engineAuthor: ContentAuthor | null;
  source: "ops" | "content_engine";
}

export interface WebsiteActivityList {
  entries: WebsiteActivityEntry[];
  /** Every entry in the period, before the filters. */
  total: number;
  /** Entries after the filters. */
  matched: number;
  next: string | null;
  /** Content-engine entries are missing (it did not answer): the screen says so. */
  engineAvailable: boolean;
  canEdit: boolean;
}

export type FallbackKind =
  | "prices"
  | "places_left"
  | "words"
  | "promotions"
  | "navigation"
  | "settings";

export interface WebsiteFallbackItem {
  id: string;
  kind: FallbackKind;
  /** The page it was served on. */
  where: string;
  /** What the visitor saw instead: `code_copy`, `last_known`, `english_only`, `none`. */
  visitorsSee: "code_copy" | "last_known" | "english_only" | "none";
  /** The language where it applies (words), or null for every language. */
  locale: ContentLocale | null;
  since: string;
  lastSeen: string;
  /** Reports in the last 7 days (0 for what Ops found itself). */
  hits: number;
  /** `reported` by the site, `found` by Ops reading the content. */
  origin: "reported" | "found";
}

export interface WebsiteFallbackReport {
  checkedAt: string;
  items: WebsiteFallbackItem[];
  /** The oldest `since`, or null when there is nothing. */
  oldestSince: string | null;
  engineAvailable: boolean;
}

export interface PublicFallbackCounted {
  kind: FallbackKind;
  path: string;
  locale: ContentLocale | null;
  /** The day (UTC) the count belongs to. */
  day: string;
  /** What is counted for that kind, path, language and day, this report included. */
  count: number;
}

export interface PublicRedirectHitCounted {
  from: string;
  counted: boolean;
}

export interface WebsiteContentOverview {
  source: "sanity" | "fake";
  engine: {
    state: "ok" | "unreachable";
    checkedAt: string;
    /** The time the counts below were read (older than `checkedAt` when the engine is down). */
    asOf: string | null;
  };
  pages: {
    total: number;
    published: number;
    drafts: number;
    scheduled: number;
    changes: number;
    missingLanguage: number;
    missingByLocale: Record<ContentLocale, number>;
  } | null;
  structure: {
    menuGroups: number;
    barTopics: number;
    checkedAt: string | null;
    pagesWithoutBar: string[];
    problems: number;
    unpublishedChanges: number;
  } | null;
  redirects: { total: number; hits7d: number; loops: number; chains: number };
  fallbacks: { count: number; oldestSince: string | null };
  recent: WebsiteActivityEntry[];
  canEdit: boolean;
}
