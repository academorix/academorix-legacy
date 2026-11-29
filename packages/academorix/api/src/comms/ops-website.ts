/**
 * The platform's website content in Ops (sites revamp wave 3g; boards OpsWordCatalogue and
 * OpsStarterTemplates): the word catalogue every academy website, widget and family email reads
 * from, and the starter templates an academy picks from. Served by `marketing`
 * (`/marketing/ops/site-words…`, `/marketing/ops/site-templates…`). Only an operator with the
 * `website_content` roster capability reaches them (anyone else is answered `not_found`); a change
 * that goes live for every academy (approve, publish, retire, bring back) also asks for a fresh
 * second factor. A words publish needs a SECOND operator: the author cannot approve their own
 * change. Every write carries an idempotency key.
 */
import type {
  Iso,
  SiteLocale,
  SiteTemplateColour,
  TemplateChange,
  TemplateCheck,
  TemplateExportFile,
} from "@academorix/domain";

import type { Idempotent } from "../core/idempotency";

/** The fifteen site languages (`SITE_LOCALES`), as the Ops screens list them. */
type Locale = SiteLocale;
type Text = Partial<Record<Locale, string>>;

// ───────────────────────────── the word catalogue ─────────────────────────────

export type OpsWordKind =
  | "button"
  | "eyebrow"
  | "sticky"
  | "form"
  | "email"
  | "heading"
  | "text"
  | "label"
  | "state";

/** What the domain's `checkPlatformWord` says about one language of one phrase. */
export interface OpsWordCheckView {
  locale: Locale;
  problem:
    | "empty"
    | "too_long"
    | "placeholder_missing"
    | "placeholder_unknown"
    | "has_link"
    | "has_markup"
    | "has_line_break"
    | "icu_broken"
    | "plural_other_missing"
    | "plural_form_invalid";
  limit?: number;
  length?: number;
  names?: readonly string[];
  /** `plural_form_invalid`: the forms the language does not have. */
  forms?: readonly string[];
}

export interface OpsWordRowView {
  key: string;
  kind: OpsWordKind;
  area: string;
  usedIn: readonly string[];
  group: string | null;
  places: readonly string[];
  /** The place ids the phrase is used in ("trial", "sticky", "email"), finer places first; `usedIn` keeps the files. */
  usedPlaces?: readonly string[];
  overridable: boolean;
  max: Record<Locale, number>;
  live: Text;
  /** The draft's words; null when the draft does not touch the phrase. */
  draft: Text | null;
  missing: readonly Locale[];
  problems: readonly OpsWordCheckView[];
  /** How many academies reword this phrase. */
  overrides: number;
}

export interface OpsWordsDraftView {
  version: number;
  status: "draft" | "waiting" | "rejected";
  authorName: string;
  submittedName: string | null;
  submittedAt: Iso | null;
  decidedName: string | null;
  decidedAt: Iso | null;
  rejectReason: string | null;
  note: string | null;
  restoredFrom: number | null;
  changes: number;
  /** The caller sent it, so cannot approve it. */
  sentByYou: boolean;
  /** It waits, and the caller is not who sent it (and, when an approver was asked, is that one). */
  canApprove: boolean;
  /** The operator asked to approve it (`usr_…`), or null when any other operator may. */
  approverId: string | null;
  /** Who is asked ("Waiting for Omar Saleh"), or null. */
  approverName: string | null;
}

/** An operator who can approve a words change: on the roster with `website_content`, not the caller. */
export interface OpsWordApproverView {
  userId: string;
  name: string;
}

/** An academy that rewords a phrase ("3 academies override this: See which"). */
export interface OpsWordOverrider {
  /** `ten_…` */
  id: string;
  name: string;
  /** The languages in which it has its own words. */
  locales: readonly Locale[];
}

export interface OpsWordOverridersView {
  key: string;
  /** All academies that reword it; `academies` lists at most 100 of them, by name. */
  total: number;
  academies: readonly OpsWordOverrider[];
}

/**
 * What putting the code's seed over the catalogue would do (`opsSiteWordsReseed` GET): phrases the
 * seed has and the catalogue lacks (`add`), phrases whose live words are still the seed's earlier
 * words and the seed has changed (`update`), and phrases an operator has reworded and so are kept
 * (`keep`: the seed differs, the operators' words stay).
 */
export interface OpsReseedPreview {
  add: number;
  update: number;
  keep: number;
}

/** What `opsReseedSiteWords` did: `version` is the published version it made, or null when nothing changed. */
export interface OpsReseedResult extends OpsReseedPreview {
  version: number | null;
}

/** A native reader's read of one language, as Ops records it (`SiteLanguageRead` in the domain). */
export interface OpsLanguageRead {
  readerName: string;
  /** The day the reader finished, `YYYY-MM-DD`. */
  readOn: string;
  /** The operator who recorded it, by name. */
  recordedBy: string;
  recordedAt: Iso;
}

/** One of the fifteen languages with its native reader's record, or `null` until one has read it. */
export interface OpsWordLanguageView {
  locale: Locale;
  /** Beta by the domain's flag before any record (English, Arabic and Russian never are). */
  beta: boolean;
  read: OpsLanguageRead | null;
}

export interface OpsWordCountsView {
  all: number;
  button: number;
  eyebrow: number;
  sticky: number;
  form: number;
  email: number;
  other: number;
  /** Phrases missing in any language of the fifteen. */
  missing: number;
  /** Phrases missing in each language (the language chooser's counts). */
  missingByLocale?: Record<Locale, number>;
  changed: number;
}

export interface OpsWordsView {
  rows: readonly OpsWordRowView[];
  /** Phrases matching the filters, before the page. */
  total: number;
  counts: OpsWordCountsView;
  draft: OpsWordsDraftView | null;
  liveVersion: number;
}

export interface OpsWordsQuery {
  q?: string;
  /** A kind, or `other` for every kind that is not one of the five chips. */
  kind?: string;
  missing?: boolean;
  /** Only phrases that lack their words in this language (one of the fifteen codes). */
  missingIn?: string;
  changed?: boolean;
  offset?: number;
  limit?: number;
}

export interface OpsWordChangeView {
  key: string;
  kind: OpsWordKind;
  locales: readonly { locale: Locale; live: string | null; draft: string }[];
  problems: readonly OpsWordCheckView[];
  overrides: number;
}

export interface OpsWordsDiffView {
  draft: OpsWordsDraftView | null;
  changes: readonly OpsWordChangeView[];
  /** Phrases the draft lacks a language for (a warning, never a block). */
  missing: number;
  /** True when sending is blocked until a problem is fixed. */
  blocked: boolean;
}

export interface OpsWordVersionView {
  version: number;
  status: "draft" | "waiting" | "rejected" | "published";
  authorName: string;
  submittedName: string | null;
  decidedName: string | null;
  at: Iso;
  changes: number;
  restoredFrom: number | null;
  /** The newest published version. */
  live: boolean;
  rejectReason: string | null;
}

// ───────────────────────────── the starter templates ─────────────────────────────

export type OpsStarterLayout = "one" | "branches" | "sports" | "full";

export interface OpsTemplateNeedsView {
  what: "branches" | "sports";
  min: number;
}

export interface OpsTemplateReadinessView {
  /** 0 to 100 per language: 100 only when nothing is missing. */
  percent: Record<Locale, number>;
  /** What is missing per language: `name`, `description` or a word name. */
  gaps: Record<Locale, readonly string[]>;
}

export interface OpsTemplateCardView {
  key: string;
  status: "live" | "draft" | "retired";
  layout: OpsStarterLayout;
  name: Text;
  description: Text;
  /** Sport keys it suits, or `any`. */
  suits: readonly string[];
  needs: OpsTemplateNeedsView | null;
  /** The card's colour (a fact of the version: frozen when published). */
  colour: SiteTemplateColour;
  /** The section kinds it includes, hero first. */
  sections: readonly string[];
  shown: { version: number; state: "draft" | "published"; at: Iso };
  live: { version: number; publishedAt: Iso; publishedByName: string } | null;
  draft: { version: number; updatedAt: Iso } | null;
  readiness: OpsTemplateReadinessView;
  copiedFrom: string | null;
  retired: { reason: string; at: Iso; byName: string } | null;
  /** Academies on any version of it. */
  academies: number;
}

export interface OpsTemplatesView {
  templates: readonly OpsTemplateCardView[];
  counts: { all: number; live: number; draft: number; retired: number };
}

export interface OpsTemplateVersionView {
  version: number;
  state: "draft" | "published";
  authorName: string;
  publishedByName: string | null;
  at: Iso;
  note: string | null;
  /** Academies that started from this version and have not changed template since. */
  academies: number;
}

export interface OpsTemplateDetailView {
  card: OpsTemplateCardView;
  versions: readonly OpsTemplateVersionView[];
  /** The draft against the live version ("What changes": Changed / Added / Updated); empty without both. */
  changes: readonly TemplateChange[];
  /**
   * The publish checks the server makes (every language ready, every text within its limit), for the
   * version shown: the draft when there is one, else the live one. The picture and preview checks
   * on the board have no server check and are not listed.
   */
  checks: readonly TemplateCheck[];
  /** Every check passes: Publish is open. */
  ready: boolean;
  /** The draft's texts when there is one, else the live version's. */
  texts: {
    version: number;
    state: "draft" | "published";
    words: Partial<Record<string, Text>>;
  };
}

export interface OpsTemplateEditInput {
  key: string;
  name?: Text;
  description?: Text;
  suits?: readonly string[];
  layout?: OpsStarterLayout;
  needs?: OpsTemplateNeedsView | null;
  colour?: SiteTemplateColour;
  /** Words to set by name; a language may be "" to clear it. */
  words?: Partial<Record<string, Text>>;
}

export interface OpsTemplatesQuery {
  status?: string;
  sport?: string;
  q?: string;
}

/** A roster administrator, named so the no-permission screen can say "Ask <name> for access". */
export interface OpsRosterAdminView {
  name: string;
  /** The operator's work address, for "Ask <name> for access" as a mail link; null when unknown. */
  email: string | null;
}

export interface OpsWebsiteApi {
  // the word catalogue
  opsSiteWords(query?: OpsWordsQuery): Promise<OpsWordsView>;
  opsSiteWordsDraft(): Promise<OpsWordsDiffView>;
  opsSiteWordVersions(): Promise<{ versions: readonly OpsWordVersionView[] }>;
  opsEditSiteWord(
    input: Idempotent & { key: string; text: Text },
  ): Promise<{ row: OpsWordRowView; draft: OpsWordsDraftView }>;
  opsRevertSiteWord(
    input: Idempotent & { key: string },
  ): Promise<{ draft: OpsWordsDraftView | null }>;
  opsDiscardSiteWords(input: Idempotent): Promise<{ discarded: boolean }>;
  opsSubmitSiteWords(
    input: Idempotent & { note?: string; approverId?: string },
  ): Promise<{ draft: OpsWordsDraftView }>;
  /** Operators who can approve the draft: roster `website_content`, the caller left out. */
  opsSiteWordApprovers(): Promise<{ operators: readonly OpsWordApproverView[] }>;
  /** The academies that reword a phrase. */
  opsSiteWordOverriders(key: string): Promise<OpsWordOverridersView>;
  /** What the code's seed would add, change or leave over the catalogue. */
  opsSiteWordsReseed(): Promise<OpsReseedPreview>;
  /** Apply the seed to phrases no operator has reworded (one published version; a second run changes nothing; asks for a fresh second factor). */
  opsReseedSiteWords(input: Idempotent): Promise<OpsReseedResult>;
  /** The fifteen languages, each with its native reader's record or `null`. */
  opsSiteWordLanguages(): Promise<{ languages: readonly OpsWordLanguageView[] }>;
  /** Record that a native reader has read a Beta language (a new read replaces the earlier one; a language that ships, a bad name and a future day are refused). */
  opsRecordLanguageRead(
    input: Idempotent & { locale: Locale; readerName: string; readOn: string },
  ): Promise<{ language: OpsWordLanguageView }>;
  /** Take a language's record back (it is Beta again). */
  opsClearLanguageRead(
    input: Idempotent & { locale: Locale },
  ): Promise<{ language: OpsWordLanguageView }>;
  opsWithdrawSiteWords(input: Idempotent): Promise<{ draft: OpsWordsDraftView }>;
  opsApproveSiteWords(input: Idempotent): Promise<{ version: number; phrases: number }>;
  opsRejectSiteWords(input: Idempotent & { reason: string }): Promise<{ draft: OpsWordsDraftView }>;
  opsRestoreSiteWords(
    input: Idempotent & { version: number },
  ): Promise<{ draft: OpsWordsDraftView }>;

  // the starter templates
  opsSiteTemplates(query?: OpsTemplatesQuery): Promise<OpsTemplatesView>;
  opsSiteTemplate(key: string): Promise<OpsTemplateDetailView>;
  opsCreateSiteTemplate(
    input: Idempotent & {
      name: Text;
      suits?: readonly string[];
      copyOf?: string;
      layout?: OpsStarterLayout;
      colour?: SiteTemplateColour;
    },
  ): Promise<{ key: string }>;
  opsEditSiteTemplate(
    input: Idempotent & OpsTemplateEditInput,
  ): Promise<{ card: OpsTemplateCardView }>;
  opsNewTemplateVersion(input: Idempotent & { key: string }): Promise<{ version: number }>;
  opsRestoreTemplateVersion(
    input: Idempotent & { key: string; version: number },
  ): Promise<{ version: number }>;
  opsDiscardTemplateDraft(input: Idempotent & { key: string }): Promise<{ discarded: boolean }>;
  opsPublishSiteTemplate(
    input: Idempotent & { key: string; note?: string },
  ): Promise<{ version: number }>;
  opsRetireSiteTemplate(
    input: Idempotent & { key: string; reason: string },
  ): Promise<{ retired: boolean }>;
  opsBringBackSiteTemplate(input: Idempotent & { key: string }): Promise<{ status: "live" }>;
  /** One template's newest version as a file (never an academy's data). */
  opsExportSiteTemplate(key: string): Promise<TemplateExportFile>;
  /** A template from a file: a draft with no academies (a copy of nothing); `key` is its new key. */
  opsImportSiteTemplate(input: Idempotent & { file: TemplateExportFile }): Promise<{ key: string }>;

  /** The operators who administer the roster, by name, for "Ask <name> for access". Any operator may read it. */
  opsRosterAdmins(): Promise<{ admins: readonly OpsRosterAdminView[] }>;
}
