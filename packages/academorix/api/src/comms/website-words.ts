/**
 * The platform word catalogue, the starter templates, the policies and the trial / VAT words
 * (sites revamp wave 3g, CONTENT-CONTROL.md; boards OpsWordCatalogue, OpsStarterTemplates,
 * EditorWords, SitePolicies), served by `marketing`:
 *
 *   Ops (`website_content` operator capability; publishing also needs a fresh second factor,
 *   `operator_step_up_required`): `/marketing/ops/site-policy-templates` (the word catalogue and the
 *   starter templates are `OpsWebsiteApi`, ops-website.ts).
 *   Console (`site.content.edit`, tenant from the session): `/marketing/site/v2/words`,
 *   `/marketing/site/v2/policies…`, `/marketing/site/v2/trial-terms`, `/marketing/site/v2/templates…`.
 *
 * Every write carries an idempotency key. The wire shapes below mirror the service's; limits come from the
 * server (`max` on each phrase), never from the client.
 */
import type {
  SitePolicyContent,
  SitePolicyKind,
  SitePolicyReviewRow,
  SiteText,
  SiteTrialTerms,
  SiteWordCheck,
  SiteWordGroup,
  SiteWordLocale,
  SiteWordPlace,
  SiteWordText,
  StarterInput,
  StarterLayout,
  StarterNeeds,
  StarterPage,
  StarterWords,
  SiteDocumentV2,
} from "@academorix/domain";

import type { Idempotent } from "../core/idempotency";

export type SitePolicyRecordKind = Extract<SitePolicyKind, "privacy" | "refunds" | "terms">;

// ───────────────────────────── the academy's own words ─────────────────────────────

export interface SiteWordPhraseView {
  key: string;
  group: SiteWordGroup;
  /** A stable slot name (`mainButton`): the editor's label key. */
  slot: string;
  places: readonly SiteWordPlace[];
  /** Characters allowed per language. */
  max: Record<SiteWordLocale, number>;
  /** The platform's words as a visitor reads them without the academy's own. */
  defaults: Record<SiteWordLocale, string>;
  /** The academy's own words (the draft); a language is absent when it has none. */
  words: SiteWordText;
  /** What visitors read now: differs from `words` until the site is published. */
  live: SiteWordText;
  problems: readonly SiteWordCheck[];
}

export interface SiteWordsView {
  phrases: readonly SiteWordPhraseView[];
  /** "3 of 14 changed", per language. */
  changed: Record<SiteWordLocale, number>;
  /** Phrases changed in one language but not another. */
  missingIn: readonly { locale: SiteWordLocale; keys: readonly string[] }[];
}

// ───────────────────────────── policies and the words on money ─────────────────────────────

export interface SitePolicyVersionView {
  version: number;
  status: "draft" | "published" | "superseded";
  templateVersion: number | null;
  restoredFrom: number | null;
  authorName: string | null;
  publishedByName: string | null;
  publishedAt: string | null;
  updatedAt: string;
}

export interface SitePolicySummary {
  kind: SitePolicyRecordKind;
  path: string;
  /** `draft` (never published), `published`, `review` (the template changed), `editing` (a newer draft). */
  state: "draft" | "published" | "review" | "editing";
  live: SitePolicyVersionView | null;
  draft: SitePolicyVersionView | null;
  template: { version: number; publishedAt: string };
  differing: number;
  shownIn: readonly string[];
}

export interface SiteTermsView {
  trial: SiteTrialTerms | null;
  vatNote: "included" | "none" | null;
  /** Finance's answer now: what a VAT note may say. */
  finance: {
    status: "unconfirmed" | "not_registered" | "registered";
    rateBps: number | null;
    currency: string;
  } | null;
}

export interface SitePoliciesView {
  policies: readonly SitePolicySummary[];
  terms: SiteTermsView;
  /** A site goes live only with a published privacy policy. */
  canGoLive: boolean;
}

export interface SitePolicyDetail {
  kind: SitePolicyRecordKind;
  template: { version: number; publishedAt: string; content: SitePolicyContent };
  live: { version: number; content: SitePolicyContent } | null;
  draft: { version: number; content: SitePolicyContent } | null;
  versions: readonly SitePolicyVersionView[];
  review: readonly SitePolicyReviewRow[];
  locales: readonly SiteWordLocale[];
}

// ───────────────────────────── starter templates ─────────────────────────────

export interface SiteTemplateChoice {
  key: string;
  version: number;
  layout: StarterLayout;
  name: SiteText;
  description: SiteText;
  suits: readonly string[];
  needs: StarterNeeds | null;
  sections: readonly string[];
  /** The words it carries, in every language: with `buildStarterDocument` they make the live preview. */
  words: StarterWords;
  /** The pages it creates, each with its title in every language. */
  pages: readonly StarterPage[];
  offered: boolean;
}

export interface SiteTemplatesView {
  templates: readonly SiteTemplateChoice[];
  suggested: string | null;
}

export interface UsedTemplate {
  document: SiteDocumentV2;
  template: { key: string; version: number };
}

// ───────────────────────────── Ops: policy templates (the words and templates are in ops-website.ts) ─────────────────────────────

export interface OpsPolicyTemplateView {
  kind: SitePolicyRecordKind;
  version: number;
  publishedAt: string;
  publishedByName: string;
  note: string | null;
  content: SitePolicyContent;
}

export interface WebsiteWordsApi {
  // the academy's own words (Website editor, Words)
  siteWordsView(): Promise<SiteWordsView>;
  saveSiteWord(
    input: Idempotent & { key: string; locale: SiteWordLocale; text: string | null },
  ): Promise<SiteWordPhraseView>;

  // policies (Website editor, Policies)
  sitePolicies(): Promise<SitePoliciesView>;
  sitePolicyDetail(kind: SitePolicyRecordKind): Promise<SitePolicyDetail>;
  startSitePolicy(
    input: Idempotent & { kind: SitePolicyRecordKind; from?: "template" | "live" },
  ): Promise<{ version: number }>;
  saveSitePolicy(
    input: Idempotent & { kind: SitePolicyRecordKind; content: SitePolicyContent },
  ): Promise<{ version: number }>;
  publishSitePolicy(
    input: Idempotent & { kind: SitePolicyRecordKind },
  ): Promise<{ version: number }>;
  discardSitePolicyDraft(
    input: Idempotent & { kind: SitePolicyRecordKind },
  ): Promise<{ discarded: boolean }>;
  restoreSitePolicy(
    input: Idempotent & { kind: SitePolicyRecordKind; version: number },
  ): Promise<{ version: number }>;
  reviewSitePolicy(
    input: Idempotent & {
      kind: SitePolicyRecordKind;
      choices: readonly { id: string; use: "mine" | "template" }[];
    },
  ): Promise<{ version: number }>;
  saveSiteTerms(
    input: Idempotent & { trial: SiteTrialTerms | null; vatNote: "included" | "none" | null },
  ): Promise<SiteTermsView>;

  // starter templates (Website editor, Start)
  siteTemplates(shape?: { branches?: number; sports?: number }): Promise<SiteTemplatesView>;
  useSiteTemplate(input: Idempotent & { key: string; input: StarterInput }): Promise<UsedTemplate>;
  /**
   * The same starting document, built and returned only: no use is recorded and nothing is audited,
   * so a live preview may ask on every change. (The Start step normally builds it itself from the
   * choice's `words` with `buildStarterDocument`; this is the server's answer for the same input.)
   */
  previewSiteTemplate(input: { key: string; input: StarterInput }): Promise<UsedTemplate>;

  // Ops: the platform's policy templates
  opsPolicyTemplates(): Promise<{ templates: readonly OpsPolicyTemplateView[] }>;
  opsPublishPolicyTemplate(
    input: Idempotent & { kind: SitePolicyRecordKind; content: SitePolicyContent; note?: string },
  ): Promise<{ kind: SitePolicyRecordKind; version: number }>;
}
