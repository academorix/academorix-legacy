import type {
  AbMetric,
  AbTest,
  AbVariantKey,
  AbVariantStats,
  AudienceFilters,
  CampaignResults,
  CampaignSchedule,
  InAppSpec,
  MarketingContent,
} from "@academorix/domain";

/*
 * marketing's wire types — the `MarketingApi` contract (`@academorix/api` marketing.ts) with ids
 * and enums widened to string. `lib/contracts-marketing.test.ts` checks each contract type fits.
 */

export interface CampaignCanWire {
  edit: boolean;
  send: boolean;
  approve: boolean;
  cancel: boolean;
  testSend: boolean;
}

export interface CampaignSummaryWire {
  id: string;
  name: string;
  kind: string;
  state: string;
  channels: string[];
  audienceLabel: string;
  recipients: number;
  sendAt: string | null;
  sentAt: string | null;
  createdByName: string;
  createdAt: string;
  results: CampaignResults;
}

export interface CampaignDetailWire extends CampaignSummaryWire {
  audienceId: string | null;
  audience: AudienceFilters;
  templateId: string | null;
  content: MarketingContent;
  schedule: CampaignSchedule | null;
  nextSendTimes: string[];
  approvalRequired: boolean;
  approvedByName: string | null;
  approvedAt: string | null;
  requestedByName: string | null;
  cancelledAt: string | null;
  version: number;
  can: CampaignCanWire;
  /** A/B test (row 2.74): variants, share, metric, wait and — once picked — the winner. */
  abTest: AbTest | null;
  /** In-app format and window (row R1-100); null for an ordinary campaign. */
  inApp: InAppSpec | null;
}

/** One A/B variant's measures and its rate on the test's metric (0–1). */
export interface AbVariantResultWire extends AbVariantStats {
  rate: number;
}

export interface CampaignSendRowWire {
  id: string;
  recipientName: string;
  channel: string;
  status: string;
  reason: string | null;
  at: string;
}

export interface CampaignResultsViewWire {
  campaignId: string;
  state: string;
  results: CampaignResults;
  recent: CampaignSendRowWire[];
  updatedAt: string;
  /** Per-variant results of an A/B campaign; null otherwise. */
  ab: {
    metric: AbMetric;
    winner: AbVariantKey | null;
    decideAt: string | null;
    variants: AbVariantResultWire[];
  } | null;
}

export interface AudienceViewWire {
  id: string;
  name: string;
  filters: AudienceFilters;
  description: string;
  updatedAt: string;
  lastCount: number | null;
}

export interface AudiencePreviewWire {
  recipients: number;
  reachable: Record<string, number>;
  excludedNoConsent: Record<string, number>;
  excludedBlocked: number;
  byPersona: { guardian: number; adult_athlete: number };
  description: string;
  bucket: string;
  approvalRequired: boolean;
}

export interface AudienceOptionsWire {
  branches: { id: string; name: string }[];
  teams: { id: string; name: string; branchName: string; sportKey: string }[];
  sports: { key: string; name: string }[];
}

export interface TemplateViewWire {
  id: string;
  name: string;
  channels: string[];
  content: MarketingContent;
  version: number;
  updatedAt: string;
  updatedByName: string;
}

export interface TemplateVersionViewWire {
  version: number;
  name: string;
  channels: string[];
  content: MarketingContent;
  updatedAt: string;
  updatedByName: string;
}

export interface TemplatePreviewWire {
  templateId: string;
  channel: string;
}

export interface TemplatePreviewResultWire {
  html: string;
  text: string;
}

export interface ReportRowWire {
  month: string;
  channel: string;
  campaigns: number;
  sent: number;
  delivered: number;
  failed: number;
  opened: number;
  clicked: number;
  unsubscribed: number;
  units: number;
}

export interface ReportWire {
  from: string;
  to: string;
  rows: ReportRowWire[];
}

export interface OverviewWire {
  campaigns: { scheduled: number; awaitingApproval: number; sentThisMonth: number };
  latest: CampaignSummaryWire[];
  consentedRecipients: Record<string, number>;
  channels: { channel: string; available: boolean; note: string | null }[];
}

export interface SettingsViewWire {
  emailFromName: string;
  emailReplyTo: string | null;
  consentTextVersion: string;
  consentText: { en: string; ar: string };
  quietHours: { start: string; end: string };
  frequencyCap: number;
  approvalThreshold: number;
  timezone: string;
  canEdit: boolean;
  version: number;
}

export interface ConsentRecordViewWire {
  id: string;
  channel: string;
  value: string;
  source: string;
  textVersion: string | null;
  actorName: string | null;
  at: string;
}

export interface ConsentChannelStateWire {
  channel: string;
  value: string;
  changedAt: string | null;
  textVersion: string | null;
}

export interface PersonConsentViewWire {
  userId: string;
  name: string;
  channels: ConsentChannelStateWire[];
  marketingBlocker: string | null;
  history: ConsentRecordViewWire[];
  consentText: { version: string; en: string; ar: string };
}

export interface ConsentLedgerRowWire {
  id: string;
  userId: string;
  name: string;
  channel: string;
  value: string;
  source: string;
  textVersion: string | null;
  actorName: string | null;
  at: string;
}

export interface ConsentLedgerPageWire {
  items: ConsentLedgerRowWire[];
  nextCursor: string | null;
}

export interface MyConsentWire {
  academyName: string;
  channels: ConsentChannelStateWire[];
  consentText: { version: string; en: string; ar: string };
}

export interface AutomationCanWire {
  edit: boolean;
  activate: boolean;
  pause: boolean;
  archive: boolean;
}

export interface AutomationViewWire {
  id: string;
  name: string;
  status: string;
  audienceId: string;
  audienceName: string;
  channels: string[];
  content: MarketingContent;
  delayDays: number;
  /** People who joined since it was switched on (waiting + sent + skipped). */
  enrolled: number;
  /** Joined, message not due yet. */
  waiting: number;
  results: CampaignResults;
  updatedAt: string;
  updatedByName: string;
  can: AutomationCanWire;
}

// --- referral programme (row 15.25) ---

export interface MyReferralWire {
  enabled: boolean;
  /** The caller's code; null while the programme is off. */
  code: string | null;
  rewardMonths: number;
  qualify: string;
  invited: number;
  qualified: number;
  rewardsOwed: number;
  rewardsApplied: number;
}

export interface ReferralWire {
  id: string;
  referrerUserId: string;
  referrerName: string;
  refereeUserId: string;
  refereeName: string;
  status: string;
  rewardMonths: number;
  /** null until the referral qualifies, then owed → applied. */
  referrerReward: string | null;
  refereeReward: string | null;
  createdAt: string;
  qualifiedAt: string | null;
  version: number;
}

export interface ReferralListWire {
  programme: { enabled: boolean; rewardMonths: number; qualify: string };
  items: ReferralWire[];
  nextCursor: string | null;
  totals: { pending: number; qualified: number; rewardsOwed: number; rewardsApplied: number };
}

// --- in-app messages (row R1-100) ----------------------------------------------------------------

/** The signed-in member's active banner or pop-up (their language; their own first name only). */
export interface MyInAppMessageWire {
  sendId: string;
  /** banner | popup */
  format: string;
  title: string;
  body: string;
  cta: { label: string; url: string } | null;
  dismissible: boolean;
  /** How to turn marketing messages off (6.2). */
  footnote: string;
  locale: string;
  endsAt: string | null;
}

export interface InAppCampaignRowWire {
  id: string;
  name: string;
  format: string;
  state: string;
  /** Showing now (sent and inside its window). */
  live: boolean;
  startsAt: string | null;
  endsAt: string | null;
  recipients: number;
  createdByName: string;
  createdAt: string;
}

export interface InAppFormatSummaryWire {
  format: string;
  live: number;
  scheduled: number;
  drafts: number;
}

export interface InAppCampaignsWire {
  formats: InAppFormatSummaryWire[];
  items: InAppCampaignRowWire[];
}

/** Counts only, never a person. */
export interface InAppResultsWire {
  campaignId: string;
  format: string;
  state: string;
  live: boolean;
  startsAt: string | null;
  endsAt: string | null;
  sentAt: string | null;
  recipients: number;
  delivered: number;
  skipped: number;
  /** Members whose app showed it at least once. */
  seen: number;
  impressions: number;
  clicked: number;
  dismissed: number;
  /** False: a website bar counts no visitor (nobody is tracked). */
  countsVisitors: boolean;
  updatedAt: string;
}

/** The academy website's live bar (public): the campaign's own words, no field, no person. */
export interface PublicWebsiteBarWire {
  id: string;
  title: string;
  body: string;
  cta: { label: string; url: string } | null;
  dismissible: boolean;
  endsAt: string | null;
  locale: string;
  /** ltr | rtl */
  dir: string;
}
