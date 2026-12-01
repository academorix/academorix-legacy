/**
 * Marketing (spec 048) — campaigns, single sends, audiences, templates, results, consent and
 * the academy's marketing settings, plus the SMS provider configuration notifications owns.
 *
 * Served by the `marketing` Encore service (`/marketing/…`, `/me/marketing-consent`) and, for
 * the SMS provider, by `notifications` (`/notifications/admin/providers/sms…`). Tenant, actor
 * and recipient always come from the session. Views carry the server's decisions (`can`,
 * counts, exclusions) so no screen recomputes consent or a permission.
 */
import type {
  AbMetric,
  AbTest,
  AbVariantKey,
  AbVariantStats,
  AccountModel,
  AudienceBucket,
  AudienceFilters,
  AutomationStatus,
  BoostArea,
  BoostAudience,
  BoostMetaReview,
  BoostPauseReason,
  BoostPromote,
  BoostShownStatus,
  BoostState,
  CampaignResults,
  CampaignSchedule,
  CampaignState,
  ConsentSource,
  ConsentValue,
  EffectiveConsentValue,
  Id,
  InAppFormat,
  InAppSpec,
  Iso,
  MarketingChannel,
  MarketingContent,
  MarketingLocale,
  MarketingSendStatus,
  ProviderStatus,
  QueuedJob,
  ReferralProgramme,
  ReferralRewardState,
  ReferralStatus,
  ShortLinkStatus,
  SiteBrandedApp,
  SiteChanges,
  SiteDocument,
  SiteDocumentV2,
  SiteImagePeople,
  SiteLanguageReadiness,
  SiteText,
  SmsProviderId,
  UtmParams,
} from "@academorix/domain";

import type { Idempotent } from "../idempotency";

// ───────────────────────────── campaigns ─────────────────────────────

export type CampaignKind = "bulk" | "single";

export interface CampaignCan {
  edit: boolean;
  send: boolean;
  approve: boolean;
  cancel: boolean;
  testSend: boolean;
}

export interface CampaignSummary {
  id: Id<"campaign">;
  name: string;
  kind: CampaignKind;
  state: CampaignState;
  channels: readonly MarketingChannel[];
  /** The saved audience's name, "Household" for a single send, or a filter description. */
  audienceLabel: string;
  /** Recipients when last evaluated (preview at scheduling, actual once sent). */
  recipients: number;
  /** Next send (scheduled), or when it went out. */
  sendAt: Iso | null;
  sentAt: Iso | null;
  createdByName: string;
  createdAt: Iso;
  results: CampaignResults;
}

export interface CampaignDetail extends CampaignSummary {
  audienceId: Id<"audience"> | null;
  audience: AudienceFilters;
  templateId: Id<"marketingTemplate"> | null;
  content: MarketingContent;
  schedule: CampaignSchedule | null;
  /** The next three send times, already moved out of quiet hours (2.5). */
  nextSendTimes: readonly Iso[];
  approvalRequired: boolean;
  approvedByName: string | null;
  approvedAt: Iso | null;
  /** Who asked to send (an approver must be someone else). */
  requestedByName: string | null;
  cancelledAt: Iso | null;
  version: number;
  can: CampaignCan;
  /** A/B test (row 2.74): variants, share, metric, wait and — once picked — the winner. */
  abTest: AbTest | null;
  /** In-app format and window (row R1-100); null for an ordinary campaign. */
  inApp: InAppSpec | null;
}

export interface CampaignQuery {
  state?: CampaignState;
  cursor?: string;
  /** ≤ 100, default 30. */
  limit?: number;
}

export interface CampaignPage {
  items: readonly CampaignSummary[];
  nextCursor: string | null;
}

export interface CampaignInput extends Idempotent {
  name: string;
  kind: CampaignKind;
  /** A saved audience, or inline filters (`userIds` for a single send). */
  audienceId?: Id<"audience"> | null;
  audience?: AudienceFilters | null;
  channels: readonly MarketingChannel[];
  templateId?: Id<"marketingTemplate"> | null;
  content: MarketingContent;
  /** Test variants first (bulk, one-off sends only). */
  abTest?: AbTest | null;
  /** An in-app format (row R1-100): channels must be `in_app` only; null = an ordinary campaign. */
  inApp?: InAppSpec | null;
}

export interface CampaignPatch extends Idempotent {
  campaignId: Id<"campaign">;
  version: number;
  name?: string;
  audienceId?: Id<"audience"> | null;
  audience?: AudienceFilters | null;
  channels?: readonly MarketingChannel[];
  templateId?: Id<"marketingTemplate"> | null;
  content?: MarketingContent;
  /** null removes the A/B test; absent leaves it. */
  abTest?: AbTest | null;
  /** null makes it an ordinary campaign; absent leaves it. */
  inApp?: InAppSpec | null;
}

export interface CampaignScheduleInput extends Idempotent {
  campaignId: Id<"campaign">;
  version: number;
  schedule: CampaignSchedule;
}

export interface CampaignTransitionInput extends Idempotent {
  campaignId: Id<"campaign">;
  version: number;
}

export interface TestSendInput extends Idempotent {
  campaignId: Id<"campaign">;
  channels: readonly MarketingChannel[];
  locale: MarketingLocale;
  /** A/B campaigns: the variant to preview. */
  variant?: AbVariantKey | null;
}

/** Test sends go to the requester's own address / devices / number only (2.4). */
export interface TestSendResult {
  results: readonly {
    channel: MarketingChannel;
    status: "sent" | "skipped" | "failed";
    /** "No phone number on your profile" — never an address. */
    note: string | null;
  }[];
}

export interface CampaignSendRow {
  id: Id<"marketingSend">;
  recipientName: string;
  channel: MarketingChannel;
  status: MarketingSendStatus;
  reason: string | null;
  at: Iso;
}

export interface CampaignResultsView {
  campaignId: Id<"campaign">;
  state: CampaignState;
  results: CampaignResults;
  /** Latest 50 recipient-channel rows (names only; no address). */
  recent: readonly CampaignSendRow[];
  updatedAt: Iso;
  /** Per-variant results of an A/B campaign (rate on the metric, 0–1); null otherwise. */
  ab: {
    metric: AbMetric;
    winner: AbVariantKey | null;
    decideAt: Iso | null;
    variants: readonly (AbVariantStats & { rate: number })[];
  } | null;
}

// ───────────────────────────── in-app messages (row R1-100) ─────────────────────────────

/**
 * The signed-in member's active banner or pop-up: their language, their own first name only
 * (never a child's), shown while they hold an in-app opt-in in both consent layers.
 */
export interface MyInAppMessage {
  sendId: Id<"marketingSend">;
  format: "banner" | "popup";
  title: string;
  body: string;
  cta: { label: string; url: string } | null;
  dismissible: boolean;
  /** How to turn marketing messages off (6.2) — shown under the message. */
  footnote: string;
  locale: MarketingLocale;
  endsAt: Iso | null;
}

export type InAppEventKind = "seen" | "clicked" | "dismissed";

export interface InAppEventInput extends Idempotent {
  sendId: Id<"marketingSend">;
  kind: InAppEventKind;
}

export interface InAppCampaignRow {
  id: Id<"campaign">;
  name: string;
  format: InAppFormat;
  state: CampaignState;
  /** Showing now (sent and inside its window) — the server's answer. */
  live: boolean;
  startsAt: Iso | null;
  endsAt: Iso | null;
  recipients: number;
  createdByName: string;
  createdAt: Iso;
}

export interface InAppFormatSummary {
  format: InAppFormat;
  live: number;
  scheduled: number;
  drafts: number;
}

export interface InAppCampaigns {
  formats: readonly InAppFormatSummary[];
  /** Newest first (≤ 200). */
  items: readonly InAppCampaignRow[];
}

/** Counts only, never a person. A website bar counts no visitor (`countsVisitors: false`). */
export interface InAppResults {
  campaignId: Id<"campaign">;
  format: InAppFormat;
  state: CampaignState;
  live: boolean;
  startsAt: Iso | null;
  endsAt: Iso | null;
  sentAt: Iso | null;
  recipients: number;
  delivered: number;
  skipped: number;
  /** Members whose app showed it at least once. */
  seen: number;
  impressions: number;
  clicked: number;
  dismissed: number;
  countsVisitors: boolean;
  updatedAt: Iso;
}

// ───────────────────────────── contact import (row 2.75) ─────────────────────────────

/** A CSV import: counts only — nobody is named, no address is kept. */
export interface ContactImport {
  id: Id<"contactImport">;
  channels: readonly MarketingChannel[];
  evidence: string;
  rows: number;
  invalid: number;
  unmatched: number;
  /** Not a guardian or adult athlete here (a minor is counted here, never named). */
  notEligible: number;
  already: number;
  optedOut: number;
  invited: number;
  sent: number;
  confirmed: number;
  createdByName: string;
  createdAt: Iso;
}

export interface ContactImportInput extends Idempotent {
  /** The CSV file's text; only the email column is read. */
  csv: string;
  channels: readonly MarketingChannel[];
  /** Where the academy collected the consent (no personal details). */
  evidence: string;
}

// ───────────────────────────── audiences ─────────────────────────────

export interface AudienceView {
  id: Id<"audience">;
  name: string;
  filters: AudienceFilters;
  description: string;
  updatedAt: Iso;
  /** Recipients at the last preview (null = never previewed). */
  lastCount: number | null;
}

export interface AudienceInput extends Idempotent {
  name: string;
  filters: AudienceFilters;
}

export interface AudiencePatch extends Idempotent {
  audienceId: Id<"audience">;
  name?: string;
  filters?: AudienceFilters;
  archived?: boolean;
}

export interface AudiencePreviewInput {
  filters: AudienceFilters;
  channels: readonly MarketingChannel[];
}

/** Live counts for the audience step (2.2): who is in, and who is out per channel and why. */
export interface MarketingAudiencePreview {
  /** Guardians and adult athletes matching the filters (minors never counted). */
  recipients: number;
  /** Per channel: reachable now (consented, not blocked, has an address). */
  reachable: Partial<Record<MarketingChannel, number>>;
  excludedNoConsent: Partial<Record<MarketingChannel, number>>;
  /** CRM opt-out (`marketingBlocker`). */
  excludedBlocked: number;
  byPersona: { guardian: number; adult_athlete: number };
  description: string;
  bucket: AudienceBucket;
  approvalRequired: boolean;
}

export interface MarketingAudienceOptions {
  branches: readonly { id: string; name: string }[];
  teams: readonly { id: string; name: string; branchName: string; sportKey: string }[];
  sports: readonly { key: string; name: string }[];
}

// ───────────────────────────── templates ─────────────────────────────

export interface MarketingTemplateView {
  id: Id<"marketingTemplate">;
  name: string;
  /** Channels this template was written for (empty = any). */
  channels: readonly MarketingChannel[];
  content: MarketingContent;
  version: number;
  updatedAt: Iso;
  updatedByName: string;
}

export interface MarketingTemplateVersion {
  version: number;
  name: string;
  channels: readonly MarketingChannel[];
  content: MarketingContent;
  updatedAt: Iso;
  updatedByName: string;
}

export interface MarketingTemplatePreview {
  templateId: Id<"marketingTemplate">;
  channel: MarketingChannel;
}

export interface MarketingTemplatePreviewResult {
  html: string;
  text: string;
}

export interface MarketingTemplateInput extends Idempotent {
  name: string;
  channels: readonly MarketingChannel[];
  content: MarketingContent;
}

export interface MarketingTemplatePatch extends Idempotent {
  templateId: Id<"marketingTemplate">;
  name?: string;
  channels?: readonly MarketingChannel[];
  content?: MarketingContent;
  archived?: boolean;
}

/** Placeholders a template may use, with their labels (3.4). */
export interface PersonalisationFieldInfo {
  field: string;
  label: string;
  example: string;
}

// ───────────────────────────── automations ─────────────────────────────

/** What this member may do now (the server's answer — never recomputed on a screen). */
export interface AutomationCan {
  edit: boolean;
  activate: boolean;
  pause: boolean;
  archive: boolean;
}

/** When someone joins `audienceId`, wait `delayDays`, then send `content` once. */
export interface AutomationView {
  id: Id<"marketingAutomation">;
  name: string;
  status: AutomationStatus;
  audienceId: Id<"audience">;
  audienceName: string;
  channels: readonly MarketingChannel[];
  content: MarketingContent;
  delayDays: number;
  /** People who joined since it was switched on (people already in the audience never count). */
  enrolled: number;
  /** Joined, message not due yet. */
  waiting: number;
  results: CampaignResults;
  updatedAt: Iso;
  updatedByName: string;
  can: AutomationCan;
}

export interface AutomationInput extends Idempotent {
  name: string;
  audienceId: Id<"audience">;
  channels: readonly MarketingChannel[];
  content: MarketingContent;
  /** 0–90 (`AUTOMATION_MAX_DELAY_DAYS`). */
  delayDays: number;
}

export interface AutomationPatch extends Idempotent {
  automationId: Id<"marketingAutomation">;
  name?: string;
  audienceId?: Id<"audience">;
  channels?: readonly MarketingChannel[];
  content?: MarketingContent;
  delayDays?: number;
}

export interface AutomationStatusInput extends Idempotent {
  automationId: Id<"marketingAutomation">;
  status: Exclude<AutomationStatus, "draft">;
}

// ───────────────────────────── reports ─────────────────────────────

export interface MarketingReportRow {
  /** `YYYY-MM`. */
  month: string;
  channel: MarketingChannel;
  campaigns: number;
  sent: number;
  delivered: number;
  failed: number;
  opened: number;
  clicked: number;
  unsubscribed: number;
  /** SMS segments (units) used — Phase 2 meters them into credits. */
  units: number;
}

export interface MarketingReport {
  from: string;
  to: string;
  rows: readonly MarketingReportRow[];
}

export interface MarketingReportQuery {
  /** `YYYY-MM`, inclusive. Default: the last 6 months. */
  from?: string;
  to?: string;
}

export interface MarketingOverview {
  campaigns: { scheduled: number; awaitingApproval: number; sentThisMonth: number };
  /** The latest three campaigns' results (mobile read-only card, 1.5). */
  latest: readonly CampaignSummary[];
  consentedRecipients: Partial<Record<MarketingChannel, number>>;
  channels: readonly { channel: MarketingChannel; available: boolean; note: string | null }[];
}

// ───────────────────────────── settings ─────────────────────────────

export interface MarketingSettingsView {
  emailFromName: string;
  emailReplyTo: string | null;
  consentTextVersion: string;
  consentText: { en: string; ar: string };
  quietHours: { start: string; end: string };
  frequencyCap: number;
  approvalThreshold: number;
  timezone: string;
  /** Who may change these (`settings.tenant.edit`). */
  canEdit: boolean;
  version: number;
}

export interface MarketingSettingsPatch extends Idempotent {
  version: number;
  emailFromName?: string;
  emailReplyTo?: string | null;
  consentText?: { en: string; ar: string };
  quietHours?: { start: string; end: string };
  frequencyCap?: number;
  approvalThreshold?: number;
}

// ───────────────────────────── consent ─────────────────────────────

export interface ConsentRecordView {
  id: Id<"marketingConsent">;
  channel: MarketingChannel;
  value: ConsentValue;
  source: ConsentSource;
  textVersion: string | null;
  actorName: string | null;
  at: Iso;
}

export interface ConsentChannelState {
  channel: MarketingChannel;
  value: EffectiveConsentValue;
  changedAt: Iso | null;
  textVersion: string | null;
}

export interface PersonConsentView {
  userId: Id<"user">;
  name: string;
  channels: readonly ConsentChannelState[];
  /** CRM opt-out — when set, no promotional send reaches this person. */
  marketingBlocker: string | null;
  history: readonly ConsentRecordView[];
  consentText: { version: string; en: string; ar: string };
}

/** One line of the consent ledger across people (row R1-96): recipients only, no evidence text. */
export interface ConsentLedgerRow {
  id: Id<"marketingConsent">;
  userId: Id<"user">;
  name: string;
  channel: MarketingChannel;
  value: ConsentValue;
  source: ConsentSource;
  textVersion: string | null;
  actorName: string | null;
  at: Iso;
}

export interface ConsentLedgerQuery {
  channel?: MarketingChannel;
  value?: ConsentValue;
  source?: ConsentSource;
  search?: string;
  cursor?: string;
  /** ≤ 200, default 50. */
  limit?: number;
}

export interface ConsentLedgerPage {
  items: readonly ConsentLedgerRow[];
  nextCursor: string | null;
}

/**
 * Staff record a person's marketing OPT-OUT on these channels (a stop request made in person or by
 * phone). ACA-2584 (CTO ruling, FIG-88): marketing consent is never on paper and never given by
 * staff, so there is no staff opt-in (the server answers `marketing_staff_cannot_record_opt_in`);
 * the person opts in themselves.
 */
export interface ConsentCaptureInput extends Idempotent {
  userId: Id<"user">;
  channels: readonly MarketingChannel[];
  value: "opt_out";
  source: "registration" | "console_staff";
  textVersion: string;
  /** "Paper form at reception", "Phone call" — no personal data. */
  evidence?: string | null;
}

export interface MyMarketingConsent {
  academyName: string;
  channels: readonly ConsentChannelState[];
  consentText: { version: string; en: string; ar: string };
}

export interface MyMarketingConsentInput extends Idempotent {
  channel: MarketingChannel;
  value: "opt_in" | "opt_out";
  textVersion: string;
}

// ───────────────────────────── SMS provider (notifications) ─────────────────────────────

export interface SmsCredentialFields {
  provider: SmsProviderId;
  /** Field names and labels the write-only form shows (never a value). */
  fields: readonly { name: string; label: string; secret: boolean }[];
}

export interface SmsProviderView {
  channel: "sms";
  provider: SmsProviderId | null;
  accountModel: AccountModel;
  /** Sender ID (Unifonic) or Messaging Service SID / number (Twilio). Not secret. */
  sender: string | null;
  status: ProviderStatus;
  pausedReason: string | null;
  verifiedAt: Iso | null;
  /** BYO only: write-only credentials — "set on <date>", never the value. */
  credentials: { set: boolean; setAt: Iso | null; setByName: string | null };
  /** Whether the platform account for this provider is configured in this environment. */
  managedAvailable: Record<SmsProviderId, boolean>;
  credentialFields: readonly SmsCredentialFields[];
  canEdit: boolean;
  /** Whether the caller may write or replace the credentials (owner / admin by default). */
  canEditCredentials: boolean;
  version: number;
}

export interface SmsProviderInput extends Idempotent {
  version: number;
  provider: SmsProviderId;
  accountModel: AccountModel;
  sender: string;
}

/** Write-only: the values are encrypted and never returned (7.2, 7.4). */
export interface SmsCredentialsInput extends Idempotent {
  provider: SmsProviderId;
  values: Record<string, string>;
}

export interface SmsVerifyInput extends Idempotent {
  /** The admin's own number in E.164 — the test send goes only there (7.3). */
  testNumber: string;
}

export interface SmsVerifyResult {
  status: ProviderStatus;
  /** "Twilio refused the credentials", "Test SMS sent" — never a credential. */
  message: string;
}

/** The academy website in the editor (Settings → Website, ADR-0021, row 15.22). */
export interface SiteEditorView {
  draft: SiteDocument;
  /** What visitors see now; null = the site isn't live yet. */
  published: SiteDocument | null;
  /** The draft differs from what is live. */
  unpublishedChanges: boolean;
  /** 0 = never saved (the draft is the starter site). Send it back on save / publish. */
  version: number;
  updatedAt: Iso | null;
  publishedAt: Iso | null;
  canEdit: boolean;
}

export interface SaveSiteInput extends Idempotent {
  /** The version the editor loaded; a stale one answers `aborted` (reload). */
  version: number;
  draft: SiteDocument;
}

// ───────────────── the Website editor (v2, plan sites-builder-2026-11-12 §3) ─────────────────

/** `GET /marketing/site/v2` (and every v2 write's answer): the draft as v2, what is live. */
export interface SiteEditorV2View {
  draft: SiteDocumentV2;
  /** What visitors see now as v2 (a classic copy upgraded); null = the site isn't live. */
  published: SiteDocumentV2 | null;
  /** Which renderer the live copy uses; null = not live. */
  renderer: "classic" | "v2" | null;
  unpublishedChanges: boolean;
  /** 0 = never saved. Send it back on save / publish; a stale one answers `aborted`. */
  version: number;
  updatedAt: Iso | null;
  publishedAt: Iso | null;
  /** A classic copy exists to go back to ("Back to classic"). */
  canRevert: boolean;
  /** The caller may choose fee plans and show fees (commerce decides). */
  canShowFees: boolean;
  canEdit: boolean;
  /** The template the draft was started from (the Design tab's template card); null = none. */
  template: string | null;
  /** Who saved the draft since it last went live (EditorHistory); `you` marks the caller. */
  editedBy: readonly { name: string | null; you: boolean }[];
  /** For an editor who can't publish the brand: up to three names who can ("Ask Khalid …"). */
  brandPublishers: readonly string[];
  /**
   * The LIVE site's branches with their public keys (the widget set-up's branch radios,
   * `data-branch`); empty before the first publish.
   */
  branchKeys: readonly { ref: string; key: string; label: SiteText }[];
  /** The branded app add-on as the App settings show it (canvas EditorApp). */
  brandedApp: SiteBrandedApp;
  /**
   * The post links of the draft's social sections whose post no longer exists on its service
   * (canvas EditorEmbedBlocks "When the post is gone"; the daily check). Absent = none.
   */
  gonePosts?: readonly string[];
  /**
   * Publish readiness per language of the DRAFT (default language first): how many of its texts each
   * language has, which are missing, whether a Beta language has been confirmed by the academy. A
   * language with gaps may still be published (the site shows the default language's words there).
   */
  languages?: readonly SiteLanguageReadiness[];
}

export interface SaveSiteV2Input extends Idempotent {
  version: number;
  draft: SiteDocumentV2;
  /** Start only: the template the draft is made from (kept until another Start). */
  template?: string | null;
}

/** How each half of a Publish went. The only half state possible is brand new, site old. */
export interface SitePublishResult {
  site: "ok" | { error: string };
  /** "skipped": nothing staged, or the publisher can't change the brand. */
  brand: "ok" | "skipped" | { error: string };
}

/** `PUT /marketing/site/v2/publish`: the editor view plus each half's outcome (F7). */
export interface SitePublishV2View extends SiteEditorV2View {
  result: SitePublishResult;
}

/**
 * One kept publish of the website (`GET /marketing/site/v2/versions`, canvas EditorHistory): who
 * and when, and what that publish changed against the copy live before it (ids; the screen names
 * them). The last 50, none older than 12 months.
 */
export interface SiteVersionSummary {
  id: string;
  /** 1, 2, 3 … per academy: "Version 12". */
  number: number;
  publishedAt: Iso;
  /** The publisher's name now; null when unknown. */
  publishedBy: string | null;
  changes: SiteChanges;
  /** Visitors see this version now. */
  live: boolean;
}

export interface SiteVersionList {
  versions: readonly SiteVersionSummary[];
  kept: number;
  maxAgeDays: number;
}

/** `GET /marketing/site/v2/versions/:id`: one version with its document, to compare. */
export interface SiteVersionDetail extends SiteVersionSummary {
  document: SiteDocumentV2;
}

/** `POST /marketing/site/v2/versions/:id/restore`: the draft is now that version. */
export interface SiteRestoreView extends SiteEditorV2View {
  restored: {
    number: number;
    /** Chosen records the version had that can't come back (archived, or not yours to choose). */
    leftOutRecords: number;
    /** Pictures the version had that the public site won't show now. */
    hiddenPictures: number;
  };
}

/** `POST /marketing/site/v2/preview`: a short-lived preview token, bound server-side to the caller. */
export interface SitePreviewToken {
  token: string;
  expiresAt: Iso;
}

/**
 * `POST /marketing/site/v2/preview/view` (header `X-Preview-Token`): a one-minute handle for the
 * framed address `/~preview/<handle>/<path>`. The token itself never appears in a URL.
 */
export interface SitePreviewView {
  handle: string;
  expiresAt: Iso;
}

/** The kinds of record a published website can name (`GET /marketing/site/references`). */
export type SiteReferenceKind = "team" | "plan" | "trial" | "branch";

/** `GET /marketing/site/references`: the ids, and per id its public label and the pages showing it. */
export interface SiteReferences {
  ids: string[];
  refs: readonly {
    id: string;
    /** The label the website gives the record (site's first language); null when none. */
    label: string | null;
    pages: readonly { id: string; path: string; title: string }[];
  }[];
}

// ───────────────────────────── referrals (row 15.25) ─────────────────────────────

export interface ReferralView {
  id: Id<"referral">;
  referrerUserId: Id<"user">;
  referrerName: string;
  refereeUserId: Id<"user">;
  refereeName: string;
  status: ReferralStatus;
  rewardMonths: number;
  /** null until the referral qualifies, then owed → applied. */
  referrerReward: ReferralRewardState | null;
  refereeReward: ReferralRewardState | null;
  createdAt: Iso;
  qualifiedAt: Iso | null;
  version: number;
}

export interface ReferralQuery {
  /** pending · qualified · owed (a reward still to give) */
  status?: "pending" | "qualified" | "owed";
  cursor?: string;
  limit?: number;
}

export interface ReferralPage {
  programme: ReferralProgramme;
  items: readonly ReferralView[];
  nextCursor: string | null;
  totals: { pending: number; qualified: number; rewardsOwed: number; rewardsApplied: number };
}

export interface ApplyReferralRewardInput extends Idempotent {
  referralId: Id<"referral">;
  side: "referrer" | "referee";
  version: number;
}

/** The caller's own invite: code (null while the programme is off) and counts. */
export interface MyReferral {
  enabled: boolean;
  code: string | null;
  rewardMonths: number;
  qualify: ReferralProgramme["qualify"];
  invited: number;
  qualified: number;
  rewardsOwed: number;
  rewardsApplied: number;
}

// ───────────────────────────── short links + QR (row 11.7) ─────────────────────────────

/** A signed, optionally expiring, revocable short link. Scans are PII-free day counters. */
export interface ShortLink {
  id: Id<"shortLink">;
  label: string;
  code: string;
  /** What to share or print as a QR. */
  url: string;
  /** The destination, UTM included. */
  targetUrl: string;
  status: ShortLinkStatus;
  expiresAt: Iso | null;
  revokedAt: Iso | null;
  createdAt: Iso;
  /** All-time scans. */
  scans: number;
}

/** Scans on one UTC day (`YYYY-MM-DD`). */
export interface ShortLinkScanDay {
  day: string;
  scans: number;
}

export interface ShortLinkInput extends Idempotent {
  label: string;
  targetUrl: string;
  /** Applied with the house convention (`withUtm`); omitted = the target as given. */
  utm?: UtmParams;
  /** Omitted = never expires. */
  expiresAt?: Iso;
}

// ───────────────────────────── the Meta ad-account connector + Boost (ACA-1521) ─────────────────────────────

/** The connection's state as the server keeps it (`never`: no connection was ever made). */
export type MetaAdsStatus = "never" | "pending" | "connected" | "needs_reconnect" | "disconnected";

/** One ad account or page Meta listed at connect. Never a Meta id: a random choice id and the last four digits. */
export interface MetaAdChoice {
  /** Random per connect; what the console sends back to choose it. */
  choice: string;
  name: string;
  /** Accounts only: the currency and the id's last four digits ("•••• 0400"). */
  currency: string | null;
  maskedId: string | null;
  /** Accounts only: Meta says it can run adverts. */
  active: boolean;
}

/**
 * How boosts are approved in the caller's academy, as the server answers it for this member (ACA-1521
 * round 2). The console words the approval from it; it never works the rule out itself.
 */
export interface BoostApproval {
  /** "Require a second approver for boosts" is on: two different people, always. */
  secondApproverRequired: boolean;
  /** This member may approve a boost they send, after confirming it's them (a step-up). */
  canSelfApprove: boolean;
}

/**
 * One audience the New boost flow may offer (ACA-1521 round 2): the server's enum, Meta's own targeting
 * inside the area around the venue, from 18. The console lists exactly these and invents no other.
 */
export interface BoostAudienceChoice {
  /** `guardians_nearby`: parents in the area · `adults_18_plus`: adults in the area. */
  id: BoostAudience;
  /** The audience's youngest age: 18 for every audience, never a choice. */
  ageMin: number;
}

/** `GET /marketing/meta-ads` — the academy's Meta connection with the server's answers. Never a token. */
export interface MetaAdsView {
  /** Ops switched the connector on for this academy (`marketing.metaAds`). */
  available: boolean;
  /** Boost is switched on for this academy (`marketing.boost`). */
  boostAvailable: boolean;
  /** The Meta app is configured in this environment. */
  configured: boolean;
  /** The academy has the Ads connector add-on. */
  hasApp: boolean;
  /** The caller holds `marketing.manage` (the server's answer). */
  canManage: boolean;
  status: MetaAdsStatus;
  statusReason: string | null;
  /** The ad account and page in use, or null until chosen. */
  adAccount: { name: string; currency: string; maskedId: string } | null;
  page: { name: string } | null;
  /**
   * The Instagram account Meta links to the chosen page, by its @username only (never its id), or null
   * while no page is chosen, the page has none, or Meta does not share it.
   */
  instagram: { name: string } | null;
  /** What Meta listed at connect (empty unless connected). */
  accounts: readonly MetaAdChoice[];
  pages: readonly MetaAdChoice[];
  connectedByName: string;
  connectedAt: Iso | null;
  /** When Meta's access runs out (about 60 days after connect). */
  accessEndsAt: Iso | null;
  /** How a boost sent from here is approved (the New boost drawer words its last step from it). */
  boostApproval: BoostApproval;
  /** The audiences a boost may pick (the server's enum; the New boost drawer lists exactly these). */
  boostAudiences: readonly BoostAudienceChoice[];
  version: number;
}

/** `POST /marketing/meta-ads/connect` — Meta's own sign-in page for this academy (ten minutes). */
export interface MetaAdsConnectStart {
  authorizeUrl: string;
  expiresAt: Iso;
}

export interface MetaAdsChooseInput extends Idempotent {
  accountChoice: string;
  pageChoice: string;
  version: number;
}

/** The paid Meta part of a boost as the server returns it (money: integer minor units of `currency`). */
export interface BoostMetaView {
  promote: BoostPromote | null;
  /** Who sees the advert (the server's enum); null on a boost made before the flow asked. */
  audience: BoostAudience | null;
  /** The advert's youngest age: 18, for every audience. */
  ageMin: number;
  imageKey: string | null;
  headline: string;
  primaryText: string;
  link: string;
  area: BoostArea;
  dailyBudgetMinor: number;
  currency: string;
  /** The most the boost can spend: the daily budget for every day it runs. */
  maxSpendMinor: number;
}

/** Meta's figures for an advert, exactly as Meta reports them (nothing worked out by Academorix). */
export interface BoostResults {
  spendMinor: number;
  currency: string;
  impressions: number;
  clicks: number;
  reach: number;
  /** The leads Meta reports; null while Meta reports none ("No figures yet"). */
  signUps: number | null;
  updatedAt: Iso | null;
}

export interface BoostSummary {
  id: Id<"boost">;
  name: string;
  state: BoostState;
  /** One word with an icon in the console (domain `boostShownStatus`). */
  shownStatus: BoostShownStatus;
  metaReview: BoostMetaReview | null;
  promote: BoostPromote | null;
  startsAt: Iso;
  endsAt: Iso;
  onMeta: boolean;
  ownChannels: readonly MarketingChannel[];
  results: BoostResults | null;
  createdAt: Iso;
  version: number;
}

/** One athlete tagged in an advert's picture and whether their photo consent covers advertising. */
export interface BoostPictureAthlete {
  id: Id<"athlete">;
  /** For the academy's staff only; never on a public page, never sent to Meta. */
  name: string;
  covered: boolean;
}

/** A picture of the academy's media with its photo-consent check now (`ok`: it may go in an advert). */
export interface BoostPicture {
  key: string;
  people: SiteImagePeople;
  ok: boolean;
  athletes: readonly BoostPictureAthlete[];
  /** A five-minute thumbnail link, or null while the derived copy isn't ready. */
  url: string | null;
  /** The picture was removed from the media. */
  gone: boolean;
}

export interface BoostDetail extends BoostSummary {
  meta: BoostMetaView | null;
  ownContent: MarketingContent | null;
  ownAudience: AudienceFilters | null;
  campaignId: Id<"campaign"> | null;
  failureReason: string | null;
  pauseReason: BoostPauseReason | null;
  createdByName: string;
  submittedByName: string;
  approvedByName: string;
  submittedAt: Iso | null;
  approvedAt: Iso | null;
  launchedAt: Iso | null;
  pausedAt: Iso | null;
  endedAt: Iso | null;
  picture: BoostPicture | null;
  /** The server's answers for this caller and this boost. */
  canManage: boolean;
  /** This member may approve it now (after a step-up when `approveNeedsStepUp`). */
  canApprove: boolean;
  /** This member made or sent it: approving asks them to confirm it's them first. */
  approveNeedsStepUp: boolean;
  /** The academy requires a second approver for boosts. */
  secondApproverRequired: boolean;
}

export interface BoostList {
  /** Boost is switched on for this academy. */
  available: boolean;
  canManage: boolean;
  approval: BoostApproval;
  items: readonly BoostSummary[];
}

/** The paid Meta part a member writes; the server sets the currency from the connected ad account. */
export interface BoostMetaInput {
  promote: BoostPromote;
  /** One of the server's audiences (`MetaAdsView.boostAudiences`); there is no age field. */
  audience: BoostAudience;
  imageKey: string | null;
  headline: string;
  primaryText: string;
  link: string;
  area: BoostArea;
  /** Integer minor units per day of the connected ad account's currency. */
  dailyBudgetMinor: number;
}

export interface BoostInput extends Idempotent {
  name: string;
  startsAt: Iso;
  endsAt: Iso;
  meta: BoostMetaInput | null;
  ownChannels?: readonly MarketingChannel[];
}

export interface BoostPatch extends BoostInput {
  boostId: Id<"boost">;
  version: number;
}

/** Send, send back, cancel, approve, pause, resume or end a boost (the version guards a stale screen). */
export interface BoostTransitionInput extends Idempotent {
  boostId: Id<"boost">;
  version: number;
}

export interface MarketingApi {
  // overview
  marketingOverview(): Promise<MarketingOverview>;
  // campaigns
  campaigns(q?: CampaignQuery): Promise<CampaignPage>;
  campaign(campaignId: Id<"campaign">): Promise<CampaignDetail>;
  createCampaign(input: CampaignInput): Promise<CampaignDetail>;
  updateCampaign(input: CampaignPatch): Promise<CampaignDetail>;
  scheduleCampaign(input: CampaignScheduleInput): Promise<CampaignDetail>;
  approveCampaign(input: CampaignTransitionInput): Promise<CampaignDetail>;
  cancelCampaign(input: CampaignTransitionInput): Promise<CampaignDetail>;
  testSendCampaign(input: TestSendInput): Promise<TestSendResult>;
  campaignResults(campaignId: Id<"campaign">): Promise<CampaignResultsView>;
  // in-app messages (row R1-100)
  /** In-app campaigns and live / scheduled / draft counts per format (`marketing.view`). */
  inAppCampaigns(): Promise<InAppCampaigns>;
  inAppResults(campaignId: Id<"campaign">): Promise<InAppResults>;
  /** The caller's own active banner or pop-up (null = nothing to show). */
  myInAppMessage(format?: "banner" | "popup"): Promise<{ message: MyInAppMessage | null }>;
  /** The caller marks their own message seen, clicked or dismissed. */
  recordInAppEvent(input: InAppEventInput): Promise<{ recorded: boolean }>;
  // contact import with double opt-in (row 2.75)
  contactImports(): Promise<{ items: readonly ContactImport[] }>;
  importContacts(input: ContactImportInput): Promise<ContactImport>;
  // audiences
  audiences(): Promise<{ items: readonly AudienceView[] }>;
  audienceOptions(): Promise<MarketingAudienceOptions>;
  createAudience(input: AudienceInput): Promise<AudienceView>;
  updateAudience(input: AudiencePatch): Promise<AudienceView>;
  previewMarketingAudience(input: AudiencePreviewInput): Promise<MarketingAudiencePreview>;
  // templates
  marketingTemplates(): Promise<{
    items: readonly MarketingTemplateView[];
    fields: readonly PersonalisationFieldInfo[];
  }>;
  createMarketingTemplate(input: MarketingTemplateInput): Promise<MarketingTemplateView>;
  updateMarketingTemplate(input: MarketingTemplatePatch): Promise<MarketingTemplateView>;
  templateVersions(templateId: Id<"marketingTemplate">): Promise<{
    items: readonly MarketingTemplateVersion[];
  }>;
  restoreTemplateVersion(input: {
    templateId: Id<"marketingTemplate">;
    version: number;
    idempotencyKey: string;
  }): Promise<MarketingTemplateView>;
  previewTemplate(input: MarketingTemplatePreview): Promise<MarketingTemplatePreviewResult>;
  // automations
  automations(): Promise<{ items: readonly AutomationView[] }>;
  createAutomation(input: AutomationInput): Promise<AutomationView>;
  updateAutomation(input: AutomationPatch): Promise<AutomationView>;
  setAutomationStatus(input: AutomationStatusInput): Promise<AutomationView>;
  // reports
  marketingReport(q?: MarketingReportQuery): Promise<MarketingReport>;
  /** The report as CSV — a background job (row 20.14); the finished job carries the file. */
  marketingReportCsv(q?: MarketingReportQuery): Promise<QueuedJob>;
  // settings
  marketingSettings(): Promise<MarketingSettingsView>;
  updateMarketingSettings(input: MarketingSettingsPatch): Promise<MarketingSettingsView>;
  // consent
  /** The ledger across people, newest first (`marketing.view`; row R1-96). */
  marketingConsentLedger(q?: ConsentLedgerQuery): Promise<ConsentLedgerPage>;
  personMarketingConsent(userId: Id<"user">): Promise<PersonConsentView>;
  recordMarketingConsent(input: ConsentCaptureInput): Promise<PersonConsentView>;
  myMarketingConsent(): Promise<MyMarketingConsent>;
  setMyMarketingConsent(input: MyMarketingConsentInput): Promise<MyMarketingConsent>;
  // academy website (ADR-0021)
  siteEditor(): Promise<SiteEditorView>;
  saveSite(input: SaveSiteInput): Promise<SiteEditorView>;
  publishSite(input: Idempotent & { version: number }): Promise<SiteEditorView>;
  /**
   * Attach the caller's own `site_share_image` upload to the academy (ACA-712) and answer its
   * public address for `seo.ogImage` (either editor; `site.content.edit`).
   */
  attachSiteShareImage(input: Idempotent & { fileId: string }): Promise<{ url: string }>;
  // the Website editor (v2, behind `sites.builder`; the server refuses with it off)
  siteEditorV2(): Promise<SiteEditorV2View>;
  saveSiteV2(input: SaveSiteV2Input): Promise<SiteEditorV2View>;
  publishSiteV2(input: Idempotent & { version: number }): Promise<SitePublishV2View>;
  revertSiteV2(input: Idempotent): Promise<SiteEditorV2View>;
  /** The kept published versions, newest first (canvas EditorHistory). */
  siteVersions(): Promise<SiteVersionList>;
  siteVersion(id: string): Promise<SiteVersionDetail>;
  /** A kept version becomes the draft (the save's version guard applies). */
  restoreSiteVersion(input: Idempotent & { id: string; version: number }): Promise<SiteRestoreView>;
  /** Take the website offline (either editor; no flag needed to take a site down). */
  unpublishSite(input: Idempotent): Promise<{ unpublished: boolean }>;
  /** Mint (or renew) the caller's preview token; the server checks the request's Origin. */
  mintSitePreview(renewToken?: string): Promise<SitePreviewToken>;
  /** A fresh one-minute frame handle for the held preview token (several may exist at once). */
  mintSitePreviewView(token: string): Promise<SitePreviewView>;
  endSitePreview(): Promise<void>;
  /**
   * `GET /marketing/site/references?kind=` — the public ids of the records of that kind the
   * PUBLISHED website names, limited to those the caller may read (each owner decides). Empty
   * while `sites.builder` is off. Drives the "Shown on the website" chips.
   */
  siteReferences(kind: SiteReferenceKind): Promise<SiteReferences>;
  // SMS provider (notifications)
  smsProvider(): Promise<SmsProviderView>;
  updateSmsProvider(input: SmsProviderInput): Promise<SmsProviderView>;
  setSmsCredentials(input: SmsCredentialsInput): Promise<SmsProviderView>;
  verifySmsProvider(input: SmsVerifyInput): Promise<SmsVerifyResult>;
  // referrals (row 15.25)
  referrals(q?: ReferralQuery): Promise<ReferralPage>;
  applyReferralReward(input: ApplyReferralRewardInput): Promise<ReferralView>;
  myReferral(): Promise<MyReferral>;
  // short links + QR (row 11.7)
  shortLinks(): Promise<{ items: readonly ShortLink[] }>;
  createShortLink(input: ShortLinkInput): Promise<ShortLink>;
  revokeShortLink(input: Idempotent & { linkId: Id<"shortLink"> }): Promise<ShortLink>;
  shortLinkScans(
    linkId: Id<"shortLink">,
    days?: number,
  ): Promise<{ items: readonly ShortLinkScanDay[] }>;
  // the Meta ad-account connector (ACA-1521): the academy's own account; Academorix never holds ad money
  metaAdsConnection(): Promise<MetaAdsView>;
  connectMetaAds(input: Idempotent): Promise<MetaAdsConnectStart>;
  chooseMetaAdAccount(input: MetaAdsChooseInput): Promise<MetaAdsView>;
  disconnectMetaAds(input: Idempotent): Promise<MetaAdsView>;
  // Boost (ACA-1521): one guided advert, adults only, approved by a member who neither made nor sent it
  boosts(q?: { limit?: number }): Promise<BoostList>;
  boost(boostId: Id<"boost">): Promise<BoostDetail>;
  boostPictures(): Promise<{ items: readonly BoostPicture[] }>;
  createBoost(input: BoostInput): Promise<BoostDetail>;
  updateBoost(input: BoostPatch): Promise<BoostDetail>;
  submitBoost(input: BoostTransitionInput): Promise<BoostDetail>;
  returnBoost(input: BoostTransitionInput): Promise<BoostDetail>;
  cancelBoost(input: BoostTransitionInput): Promise<BoostDetail>;
  approveBoost(input: BoostTransitionInput): Promise<BoostDetail>;
  pauseBoost(input: BoostTransitionInput): Promise<BoostDetail>;
  resumeBoost(input: BoostTransitionInput): Promise<BoostDetail>;
  endBoost(input: BoostTransitionInput): Promise<BoostDetail>;
}
