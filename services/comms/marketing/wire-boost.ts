import type {
  AudienceFilters,
  BoostArea,
  BoostPauseReason,
  BoostState,
  MarketingChannel,
  MarketingContent,
} from "@academorix/domain";

/*
 * Wire shapes of the Meta ad-account connector and Boost (ACA-1521). Never a token, never an ad
 * account id or page id (the console chooses by a random choice id and sees the last four digits),
 * never a Meta object id.
 */

/** One ad account or page Meta listed at connect, as the console may show it. */
export interface MetaAdChoiceWire {
  /** Random per connect; what the console sends back to choose it. */
  choice: string;
  name: string;
  /** Accounts only: the currency and the id's last four digits ("•••• 0400"). */
  currency: string | null;
  maskedId: string | null;
  /** Accounts only: Meta says it can run adverts. */
  active: boolean;
}

export interface MetaAdsWire {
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
  status: "never" | "pending" | "connected" | "needs_reconnect" | "disconnected";
  statusReason: string | null;
  /** The ad account and page in use, or null until chosen. */
  adAccount: { name: string; currency: string; maskedId: string } | null;
  page: { name: string } | null;
  /** What Meta listed at connect (empty unless connected). */
  accounts: MetaAdChoiceWire[];
  pages: MetaAdChoiceWire[];
  connectedByName: string;
  connectedAt: string | null;
  /** When Meta's access runs out (about 60 days after connect); connect again before then. */
  accessEndsAt: string | null;
  version: number;
}

export interface BoostMetaWire {
  headline: string;
  primaryText: string;
  link: string;
  area: BoostArea;
  /** Integer minor units of `currency` per day. */
  dailyBudgetMinor: number;
  currency: string;
  /** The most the boost can spend: the daily budget for every day it runs (minor units). */
  maxSpendMinor: number;
}

export interface BoostResultsWire {
  /** Integer minor units of the ad account's currency. */
  spendMinor: number;
  currency: string;
  impressions: number;
  clicks: number;
  updatedAt: string | null;
}

export interface BoostSummaryWire {
  id: string;
  name: string;
  state: BoostState;
  startsAt: string;
  endsAt: string;
  onMeta: boolean;
  ownChannels: MarketingChannel[];
  results: BoostResultsWire | null;
  createdAt: string;
  version: number;
}

export interface BoostDetailWire extends BoostSummaryWire {
  meta: BoostMetaWire | null;
  ownContent: MarketingContent | null;
  ownAudience: AudienceFilters | null;
  /** The own-channel campaign made at approval (its results are the campaign's). */
  campaignId: string | null;
  failureReason: string | null;
  pauseReason: BoostPauseReason | null;
  createdByName: string;
  submittedByName: string;
  approvedByName: string;
  submittedAt: string | null;
  approvedAt: string | null;
  launchedAt: string | null;
  pausedAt: string | null;
  endedAt: string | null;
  /** The server's answers for this caller and this boost. */
  canManage: boolean;
  canApprove: boolean;
}

export interface BoostListWire {
  available: boolean;
  canManage: boolean;
  items: BoostSummaryWire[];
}
