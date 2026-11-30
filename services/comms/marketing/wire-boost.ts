import type {
  AudienceFilters,
  BoostArea,
  BoostAudience,
  BoostMetaReview,
  BoostPauseReason,
  BoostPromote,
  BoostShownStatus,
  BoostState,
  MarketingChannel,
  MarketingContent,
  SiteImagePeople,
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

/**
 * How boosts are approved in the caller's academy, as the server answers it for this member (round 2,
 * boost-approval.ts). The console words the approval from it and never works it out itself.
 */
export interface BoostApprovalWire {
  /** "Require a second approver for boosts" is on: two different people, always. */
  secondApproverRequired: boolean;
  /** This member may approve a boost they send, after confirming it's them (a step-up). */
  canSelfApprove: boolean;
}

/**
 * One audience the New boost flow may offer (round 2): the server's enum, both Meta's own targeting
 * inside the area around the venue, both from 18. The console shows these and invents no other.
 */
export interface BoostAudienceChoiceWire {
  /** guardians_nearby: parents in the area · adults_18_plus: adults in the area */
  id: BoostAudience;
  /** The audience's youngest age (18 for every audience; never a choice). */
  ageMin: number;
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
  /**
   * The Instagram account Meta links to the chosen page, by its @username only (never its id), or null
   * while no page is chosen, the page has none, or Meta does not share it.
   */
  instagram: { name: string } | null;
  /** What Meta listed at connect (empty unless connected). */
  accounts: MetaAdChoiceWire[];
  pages: MetaAdChoiceWire[];
  connectedByName: string;
  connectedAt: string | null;
  /** When Meta's access runs out (about 60 days after connect); connect again before then. */
  accessEndsAt: string | null;
  /** How a boost sent from here is approved (the New boost drawer words its last step from it). */
  boostApproval: BoostApprovalWire;
  /** The audiences a boost may pick (the server's enum; the New boost drawer lists exactly these). */
  boostAudiences: BoostAudienceChoiceWire[];
  version: number;
}

export interface BoostMetaWire {
  /** What the advert promotes; null on a boost made before the flow asked. */
  promote: BoostPromote | null;
  /** Who sees the advert (the server's enum); null on a boost made before the flow asked. */
  audience: BoostAudience | null;
  /** The advert's youngest age: 18, for every audience. */
  ageMin: number;
  /** The advert's picture (a key of the academy's media), or null. */
  imageKey: string | null;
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

/** Meta's figures for an advert, exactly as Meta reports them (nothing worked out by Academorix). */
export interface BoostResultsWire {
  /** Integer minor units of the ad account's currency. */
  spendMinor: number;
  currency: string;
  impressions: number;
  clicks: number;
  /** The people Meta says saw the advert. */
  reach: number;
  /** The leads Meta reports for the advert; null while Meta reports none ("No figures yet"). */
  signUps: number | null;
  updatedAt: string | null;
}

export interface BoostSummaryWire {
  id: string;
  name: string;
  state: BoostState;
  /** How the console shows it: one word with an icon (domain `boostShownStatus`). */
  shownStatus: BoostShownStatus;
  /** Meta's review of the advert; null until Meta says (or no advert). */
  metaReview: BoostMetaReview | null;
  /** What the advert promotes; null for own channels only or an older boost. */
  promote: BoostPromote | null;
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
  /** The advert's picture and its photo-consent check now, or null without one. */
  picture: BoostPictureWire | null;
  /** The server's answers for this caller and this boost. */
  canManage: boolean;
  /** This member may approve it now (after a step-up when `approveNeedsStepUp`). */
  canApprove: boolean;
  /** This member made or sent it: approving asks them to confirm it's them first. */
  approveNeedsStepUp: boolean;
  /** The academy requires a second approver for boosts. */
  secondApproverRequired: boolean;
}

/** One athlete tagged in an advert's picture and whether their photo consent covers advertising. */
export interface BoostPictureAthleteWire {
  /** `ath_…` */
  id: string;
  /** The athlete's name, for the academy's staff (never on a public page, never sent to Meta). */
  name: string;
  covered: boolean;
}

/**
 * A picture of the academy's media as Boost's picture step shows it: who is in it, the check (`ok`:
 * every tagged athlete is covered; a picture of nobody or staff passes) and a five-minute thumbnail
 * link (null when the derived copy isn't ready).
 */
export interface BoostPictureWire {
  key: string;
  people: SiteImagePeople;
  ok: boolean;
  athletes: BoostPictureAthleteWire[];
  url: string | null;
  /** True when the picture was removed from the media (a draft that used it must pick another). */
  gone: boolean;
}

export interface BoostPicturesWire {
  items: BoostPictureWire[];
}

export interface BoostListWire {
  available: boolean;
  canManage: boolean;
  approval: BoostApprovalWire;
  items: BoostSummaryWire[];
}
