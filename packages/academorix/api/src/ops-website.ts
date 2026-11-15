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
import type { Iso } from "@academorix/domain";

import type { Idempotent } from "./idempotency";

type Locale = "en" | "ar" | "ru";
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
    | "has_line_break";
  limit?: number;
  length?: number;
  names?: readonly string[];
}

export interface OpsWordRowView {
  key: string;
  kind: OpsWordKind;
  area: string;
  usedIn: readonly string[];
  group: string | null;
  places: readonly string[];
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
  /** It waits, and the caller is not who sent it. */
  canApprove: boolean;
}

export interface OpsWordCountsView {
  all: number;
  button: number;
  eyebrow: number;
  sticky: number;
  form: number;
  email: number;
  other: number;
  missing: number;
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
  /** Words to set by name; a language may be "" to clear it. */
  words?: Partial<Record<string, Text>>;
}

export interface OpsTemplatesQuery {
  status?: string;
  sport?: string;
  q?: string;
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
  opsSubmitSiteWords(input: Idempotent & { note?: string }): Promise<{ draft: OpsWordsDraftView }>;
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
}
