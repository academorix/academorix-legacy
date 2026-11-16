/**
 * Website content (Ops > Website > Pages, Page detail, Structure, Redirects, Activity) — the contract.
 * Served by `services/platform/website` (the `content-*` files). The WORDS stay in the content engine
 * (Sanity); Ops is the door: it lists pages with their languages, publishes a page's draft after the
 * checks, restores a version as a new draft, edits the site structure (the navigation documents), keeps the
 * redirects, and shows who changed what and what the site served from a fallback.
 *
 * Reads: every operator. Writes: the roster capability `website`; publish, restore, schedule, a structure
 * publish and every redirect change need a fresh second factor (`operator_step_up_required`: confirm, then
 * send the same request again). A restore needs a reason (10-500); a publish, schedule, structure publish
 * and redirect change take an optional one (10-500 when given). Saving a structure DRAFT needs only the
 * capability. Without `website` an operator gets `not_found` (hide the controls; `canEdit` says so).
 *
 * Stable error codes (add to the shared catalogue): `website_content_blocked` (a publish the checks refuse:
 * the message lists the problems; read the checks from `websitePagePublishPreview` first),
 * `website_content_invalid`, `website_content_state` (nothing to publish, not scheduled, a revision that is
 * not this page's), `website_content_unavailable` (the content engine did not answer: 503, published pages
 * on the site are not affected), `website_redirect_invalid` (a loop, or paths that are not site paths),
 * `website_redirect_exists` (a redirect from that path exists).
 *
 * THE REDIRECTS DOCUMENT the landing edge reads (`GET /website/public/redirects`, cached 60 s, no sign-in):
 * `WebsitePublicRedirects { version, generatedAt, rules: WebsiteRedirectRule[] }` where a rule is
 * `{ from: "/old", to: "/new" | "https://…", status: 301 | 302, locales: boolean }`. `from` is a site path
 * with no locale prefix, no query, no trailing slash, lower case; `to` is a site path (query and hash kept)
 * or an absolute https address; `locales: true` means the same rule applies under every language
 * prefix (`/ar/old` -> `/ar/new`, `/hi/old` -> `/hi/new`, an https `to` is left alone). Loops are impossible by construction (they cannot
 * be saved); chains may exist (a warning in Ops), so the edge follows at most 5 hops. `version` changes
 * whenever a rule changes. The edge counts a used rule with `POST /website/public/redirect-hit {from}` and
 * reports served-from-fallback with `POST /website/public/fallback-report {kind, path, locale?}` (kinds:
 * prices, places_left, words, promotions, navigation, settings); both are public, rate limited, personal-data
 * free, and NOT in the typed client (the landing calls them with `fetch`).
 */

import type { WebsiteContentLocale } from "./website";

/** One language of a page: live, a draft waiting (or never published), or not written. */
export type WebsiteLocaleStatus = "published" | "draft" | "missing";
/** Where the page stands as a whole, in the order the list reads: scheduled, then waiting changes... */
export type WebsitePageStatus =
  | "published"
  | "changes"
  | "draft"
  | "missing_language"
  | "scheduled";
/** `page` is the page-builder family: page, sport, solution, resource, legal. */
export type WebsiteContentDocType = "page" | "sport" | "solution" | "resource" | "legal";
export type WebsitePageKind =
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

export interface WebsiteContentAuthor {
  /** The content engine's user id (not an Ops operator id). */
  id: string;
  /** Null when the engine did not say. */
  name: string | null;
}

/** The status of every site language of a page (`WEBSITE_LOCALES`: fifteen). */
export type WebsitePageLanguages = Record<WebsiteContentLocale, WebsiteLocaleStatus>;

export interface WebsitePageRow {
  /** `<docType>:<slug>`. */
  key: string;
  docType: WebsiteContentDocType;
  slug: string;
  /** The public address, e.g. `/pricing` (`/` for the home page). */
  address: string;
  title: string;
  kind: WebsitePageKind;
  languages: WebsitePageLanguages;
  /** Languages with no document at all (visitors there read English). */
  missingLocales: WebsiteContentLocale[];
  /** Languages with changes waiting (a draft that differs from, or has no, live copy). */
  draftLocales: WebsiteContentLocale[];
  status: WebsitePageStatus;
  /** An ISO instant when `status` is `scheduled`. */
  scheduledFor: string | null;
  lastEditedAt: string | null;
  lastEditedBy: WebsiteContentAuthor | null;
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
  types: WebsitePageKind[];
  /** Page numbers: `limit` (default 50) and `cursor` (the offset, as a string). */
  next: string | null;
  canEdit: boolean;
  /** `sanity` live, `fake` the local stand-in (tests, local work, previews). */
  source: "sanity" | "fake";
  /** The landing's origin, for the preview. */
  previewOrigin: string;
}

export type WebsiteSectionChange = "none" | "changed" | "added" | "removed";

export interface WebsiteSectionRow {
  /** 1-based position. */
  index: number;
  key: string;
  type: string;
  /** Its own headline when it has one, else the type. */
  label: string;
  languages: WebsitePageLanguages;
  /** What the English draft changes in this section. */
  change: WebsiteSectionChange;
  /** Which languages have a draft that touches this section. */
  draftLocales: WebsiteContentLocale[];
  /** The section's words come from somewhere else: `price_book`, `promotions`, or null. */
  source: "price_book" | "promotions" | null;
}

export type WebsiteVersionAction =
  | "published"
  | "draft_saved"
  | "restored"
  | "draft_discarded"
  | "other";

export interface WebsitePageVersion {
  /** The content engine's transaction id: pass it to restore. */
  revision: string;
  locale: WebsiteContentLocale;
  action: WebsiteVersionAction;
  /** Top-level fields the change touched (names only). */
  fields: string[];
  at: string;
  by: WebsiteContentAuthor | null;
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
  locale: WebsiteContentLocale | null;
  sectionKey: string | null;
  sectionLabel: string | null;
  /** Machine code: `broken_link`, `missing_field`, `section_mismatch`, `typed_price`. */
  code: "broken_link" | "missing_field" | "section_mismatch" | "typed_price";
  /** The link address or the field name. */
  subject: string;
}

export interface WebsiteChangeSummary {
  locale: WebsiteContentLocale;
  sectionKey: string | null;
  sectionLabel: string | null;
  change: "changed" | "added" | "removed" | "document";
  /** Words that differ (0 for a removed section). */
  words: number;
}

export interface WebsitePublishPreview {
  docType: WebsiteContentDocType;
  slug: string;
  /** The languages that would go live (those with a draft, narrowed by the request). */
  locales: WebsiteContentLocale[];
  changes: WebsiteChangeSummary[];
  checks: WebsiteCheck[];
  /** False while a blocking check fails or there is nothing to publish. */
  canPublish: boolean;
  /** Languages that stay as they are. */
  unchanged: WebsiteContentLocale[];
}

export interface WebsitePageDetail {
  page: WebsitePageRow;
  sections: WebsiteSectionRow[];
  history: WebsitePageVersion[];
  publish: WebsitePublishPreview;
  /** Words the page cannot show: the listed languages read English. */
  visitorsSeeEnglish: WebsiteContentLocale[];
  /** For the preview pane: `<origin><path>` per language. */
  previewOrigin: string;
  previewPaths: WebsitePageLanguagesPaths;
  canEdit: boolean;
  source: "sanity" | "fake";
}

/** The public path of the page in every site language (English unprefixed). */
export type WebsitePageLanguagesPaths = Record<WebsiteContentLocale, string>;

export interface WebsitePublishResult {
  page: WebsitePageRow;
  published: WebsiteContentLocale[];
  /** What changed, as the preview said. */
  changes: WebsiteChangeSummary[];
}

export interface WebsiteScheduleResult {
  page: WebsitePageRow;
  scheduledFor: string | null;
}

// --- structure ---------------------------------------------------------------------------------

export interface WebsiteStructureTopic {
  label: string;
  /** The anchor on the same page (`#id` without the hash). */
  id: string | null;
  /** Another page, instead of an anchor. */
  href: string | null;
  coming: boolean;
}

export interface WebsiteStructureHeaderCta {
  /** The button's words per language (null where the language has none). */
  labels: WebsiteHeaderLabels;
  /** Where it goes (the same in every language). */
  href: string | null;
}

export interface WebsiteHeaderLabels {
  en: string | null;
  ar: string | null;
  ru: string | null;
}

export interface WebsiteStructurePage {
  href: string;
  name: string;
  /** Has a product bar entry. */
  hasBar: boolean;
  topics: WebsiteStructureTopic[];
  /** The neighbours in the menu group's order; null at the ends. */
  previous: string | null;
  next: string | null;
  headerCta: WebsiteStructureHeaderCta | null;
  /** Links on the page's own bar and header button that were checked, and how many reach nothing. */
  links: number;
  brokenLinks: number;
}

export interface WebsiteStructureGroup {
  key: string;
  label: string;
  /** A menu with a panel, or a single link with no menu. */
  kind: "menu" | "single";
  pages: WebsiteStructurePage[];
}

export type WebsiteStructureProblemCode = "broken_link";
export type WebsiteStructureWarningCode = "no_product_bar";

export interface WebsiteStructureProblem {
  code: WebsiteStructureProblemCode;
  /** Where the link sits: `menu:sports`, `footer`, `bar:/product/schedule`, `cta`... */
  where: string;
  /** The label of the item that holds it, when it has one. */
  label: string | null;
  href: string;
  blocking: boolean;
}

export interface WebsiteStructureWarning {
  code: WebsiteStructureWarningCode;
  href: string;
  name: string;
}

export interface WebsiteStructureChange {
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

export interface WebsiteStructureLinkCheck {
  checkedAt: string;
  links: number;
  problems: WebsiteStructureProblem[];
  warnings: WebsiteStructureWarning[];
}

export interface WebsiteStructure {
  locale: WebsiteContentLocale;
  groups: WebsiteStructureGroup[];
  /** A draft of the navigation exists (waiting to be published). */
  hasDraft: boolean;
  changes: WebsiteStructureChange[];
  check: WebsiteStructureLinkCheck;
  /** When the navigation was last published, from the content engine, and by whom if known. */
  publishedAt: string | null;
  publishedBy: WebsiteContentAuthor | null;
  canEdit: boolean;
  source: "sanity" | "fake";
}

/** One edit of the structure draft. `op` says which fields apply. */
export interface WebsiteStructureEdit {
  op: "set_topics" | "set_header_cta" | "move" | "start_bar" | "copy_bar";
  /** The page the edit is about. */
  href: string;
  /** set_topics: the whole list (English; other languages draw their words from the dictionary). */
  topics?: WebsiteStructureTopic[];
  /** set_header_cta: words per language (a null clears that language) and the target. */
  labels?: WebsiteHeaderLabels;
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
  published: WebsiteContentLocale[];
  linksChecked: number;
  changes: WebsiteStructureChange[];
  structure: WebsiteStructure;
}

// --- redirects ---------------------------------------------------------------------------------

export type WebsiteRedirectCheckState = "clean" | "chain" | "target_not_published" | "loop";

export interface WebsiteRedirectCheck {
  state: WebsiteRedirectCheckState;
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
  check: WebsiteRedirectCheck;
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

export type WebsiteImportRowState = "ready" | "exists" | "loop" | "invalid" | "repeated_in_file";

export interface WebsiteRedirectImportRow {
  line: number;
  from: string;
  to: string;
  kind: "permanent" | "temporary";
  state: WebsiteImportRowState;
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
export interface WebsiteRedirectRule {
  from: string;
  to: string;
  status: 301 | 302;
  /** Also applies under every language prefix (/ar, /hi, /ru ...). */
  locales: boolean;
}

export interface WebsitePublicRedirects {
  /** Bumped with every change (the number of the newest change), so the edge can tell when to reload. */
  version: string;
  generatedAt: string;
  rules: WebsiteRedirectRule[];
  /** `public, max-age=60`. */
  cacheControl: string;
}

// --- activity ----------------------------------------------------------------------------------

export type WebsiteActivityType =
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
  type: WebsiteActivityType;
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
  engineAuthor: WebsiteContentAuthor | null;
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

export type WebsiteFallbackKind =
  | "prices"
  | "places_left"
  | "words"
  | "promotions"
  | "navigation"
  | "settings";

export interface WebsiteFallbackItem {
  id: string;
  kind: WebsiteFallbackKind;
  /** The page it was served on. */
  where: string;
  /** What the visitor saw instead: `code_copy`, `last_known`, `english_only`, `none`. */
  visitorsSee: "code_copy" | "last_known" | "english_only" | "none";
  /** The language where it applies (words), or null for every language. */
  locale: WebsiteContentLocale | null;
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

export interface WebsitePublicFallbackCounted {
  kind: WebsiteFallbackKind;
  path: string;
  locale: WebsiteContentLocale | null;
  /** The day (UTC) the count belongs to. */
  day: string;
  /** What is counted for that kind, path, language and day, this report included. */
  count: number;
}

export interface WebsitePublicRedirectHitCounted {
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
    /** Per language: pages with no document at all in it (English included). */
    missingByLocale: Record<WebsiteContentLocale, number>;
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

type Idem = { idempotencyKey: string };
type Reason = { reason?: string };

export interface WebsiteContentApi {
  // pages (operator)
  websitePages(q?: {
    q?: string;
    /** A page kind: landing, product, sport... */
    type?: string;
    language?: WebsiteContentLocale;
    languageStatus?: WebsiteLocaleStatus;
    /** changes, missing_language, scheduled, draft, published. */
    status?: string;
    editedBy?: string;
    limit?: number;
    cursor?: string;
  }): Promise<WebsitePagesList>;
  websitePage(input: { docType: WebsiteContentDocType; slug: string }): Promise<WebsitePageDetail>;
  websitePagePublishPreview(input: {
    docType: WebsiteContentDocType;
    slug: string;
    /** Comma separated: `ru` or `en,ar`. Default: every language with a draft. */
    locales?: string;
  }): Promise<WebsitePublishPreview>;
  /** Fresh second factor. Refused (`website_content_blocked`) while a blocking check fails. */
  publishWebsitePage(
    input: Idem &
      Reason & { docType: WebsiteContentDocType; slug: string; locales?: WebsiteContentLocale[] },
  ): Promise<WebsitePublishResult>;
  /** Fresh second factor and a reason (10-500). Makes the version a new DRAFT; nothing goes live. */
  restoreWebsitePageVersion(
    input: Idem & {
      docType: WebsiteContentDocType;
      slug: string;
      locale: WebsiteContentLocale;
      revision: string;
      reason: string;
    },
  ): Promise<WebsitePageRow>;
  scheduleWebsitePage(
    input: Idem &
      Reason & {
        docType: WebsiteContentDocType;
        slug: string;
        /** ISO instant; the screen shows Dubai time. */
        at: string;
        locales?: WebsiteContentLocale[];
      },
  ): Promise<WebsiteScheduleResult>;
  unscheduleWebsitePage(
    input: Idem & Reason & { docType: WebsiteContentDocType; slug: string },
  ): Promise<WebsiteScheduleResult>;
  // redirects (operator)
  websiteRedirects(q?: {
    q?: string;
    /** all (default), problems, permanent, temporary. */
    filter?: string;
    limit?: number;
    cursor?: string;
  }): Promise<WebsiteRedirectsList>;
  /** The live checks as the operator types (loop, chain, repeat, target published). */
  websiteRedirectCheck(q: {
    from: string;
    to: string;
    excludeId?: string;
  }): Promise<WebsiteRedirectLiveCheck>;
  createWebsiteRedirect(
    input: Idem &
      Reason & { from: string; to: string; kind?: "permanent" | "temporary"; locales?: boolean },
  ): Promise<WebsiteRedirect>;
  updateWebsiteRedirect(
    input: Idem &
      Reason & {
        id: string;
        from?: string;
        to?: string;
        kind?: "permanent" | "temporary";
        locales?: boolean;
      },
  ): Promise<WebsiteRedirect>;
  deleteWebsiteRedirect(
    input: Idem & Reason & { id: string },
  ): Promise<{ removed: boolean; from: string }>;
  /** `from,to[,permanent|temporary]` per line; a header line is skipped; at most 500 rows are read. */
  previewWebsiteRedirectImport(
    input: Idem & { csv: string },
  ): Promise<WebsiteRedirectImportPreview>;
  importWebsiteRedirects(
    input: Idem & Reason & { csv: string },
  ): Promise<WebsiteRedirectImportResult>;
  // structure (operator)
  websiteStructure(): Promise<WebsiteStructure>;
  websiteStructureCheck(): Promise<WebsiteStructureLinkCheck>;
  /** Saves to a DRAFT of the navigation documents (capability only, no second factor). */
  saveWebsiteStructure(
    input: Idem & { edits: WebsiteStructureEdit[] },
  ): Promise<WebsiteStructureSaved>;
  /** Fresh second factor. Refused while a link reaches nothing. */
  publishWebsiteStructure(input: Idem & Reason): Promise<WebsiteStructurePublished>;
  discardWebsiteStructure(input: Idem): Promise<WebsiteStructureSaved>;
  // activity, fallbacks, overview (operator)
  websiteActivity(q?: {
    type?: WebsiteActivityType;
    actor?: string;
    result?: string;
    q?: string;
    since?: "24h" | "7d" | "30d" | "all";
    limit?: number;
    cursor?: string;
  }): Promise<WebsiteActivityList>;
  websiteFallbacks(): Promise<WebsiteFallbackReport>;
  websiteContentOverview(): Promise<WebsiteContentOverview>;
  // public (no sign-in): the document the landing edge reads
  publicWebsiteRedirects(): Promise<WebsitePublicRedirects>;
}
