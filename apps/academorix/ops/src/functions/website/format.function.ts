import type {
  CatalogueVersion,
  PromotionKind,
  PromotionShownState,
  WebsiteStatus,
} from "@academorix/api";
import {
  Ban,
  Calendar,
  CircleCheck,
  CirclePause,
  Clock,
  Flag,
  Globe,
  Hourglass,
  Pencil,
  TriangleExclamation,
  CircleXmark,
} from "@gravity-ui/icons";

import type { ChipIcon, ChipTone } from "@/components/tone-chip/tone-chip";

import type { CommonKey } from "./i18n.function";

/*
 * Ops > Website: which tone, icon and word each state gets (promotion, price version, status
 * chip, provider, a page's language), plus everything in `values.ts` (Dubai time, money as the
 * endpoint wrote it, the three wording languages, the reason rule). No React and no strings of its
 * own: a word is a key of `commonStrings` (`lib/website/i18n.ts`), so the screens translate it
 * with `useWebsiteT(commonStrings)`.
 */

/* ------------------------------------------------------------------------------------------ */
/* State chips                                                                                */
/* ------------------------------------------------------------------------------------------ */

export interface ChipLook {
  tone: ChipTone;
  icon: ChipIcon;
  /** The word, a key of `commonStrings`. */
  label: CommonKey;
}

/** A promotion's state: what it is doing now (`shownState`). Colour, icon and word together. */
export const PROMOTION_STATE: Readonly<Record<PromotionShownState, ChipLook>> = {
  draft: { tone: "default", icon: Pencil, label: "stateDraft" },
  submitted: { tone: "warning", icon: Hourglass, label: "stateSubmitted" },
  approved: { tone: "accent", icon: CircleCheck, label: "stateApproved" },
  rejected: { tone: "danger", icon: CircleXmark, label: "stateRejected" },
  scheduled: { tone: "accent", icon: Calendar, label: "stateScheduled" },
  live: { tone: "success", icon: CircleCheck, label: "stateLive" },
  paused: { tone: "default", icon: CirclePause, label: "statePaused" },
  ended: { tone: "default", icon: Flag, label: "stateEnded" },
};

/** A price catalogue version: its stored state, or what the clock makes of it. */
export const VERSION_STATE: Readonly<Record<CatalogueVersion["shownState"], ChipLook>> = {
  draft: PROMOTION_STATE.draft,
  submitted: PROMOTION_STATE.submitted,
  approved: PROMOTION_STATE.approved,
  rejected: PROMOTION_STATE.rejected,
  scheduled: PROMOTION_STATE.scheduled,
  current: { tone: "success", icon: CircleCheck, label: "versionCurrent" },
  superseded: { tone: "default", icon: Clock, label: "versionSuperseded" },
};

/** A status chip on the site (Live, Beta by invitation, Coming). */
export const SITE_STATUS: Readonly<Record<WebsiteStatus, ChipLook>> = {
  live: { tone: "success", icon: CircleCheck, label: "chipLive" },
  beta_invite: { tone: "warning", icon: Globe, label: "chipBeta" },
  coming: { tone: "default", icon: Clock, label: "chipComing" },
};

/** A provider's product status, which the code decides (locked in Ops). */
export const PROVIDER_STATUS: Readonly<Record<"live" | "coming", ChipLook>> = {
  live: SITE_STATUS.live,
  coming: SITE_STATUS.coming,
};

/** One language of a page: published, a draft waiting, or missing. */
export type LanguageState = "published" | "draft" | "missing";
export const LANGUAGE_STATE: Readonly<Record<LanguageState, ChipLook>> = {
  published: { tone: "success", icon: CircleCheck, label: "langPublished" },
  draft: { tone: "accent", icon: Pencil, label: "langDraft" },
  missing: { tone: "warning", icon: TriangleExclamation, label: "langMissing" },
};

/** A read-only or blocked thing (a lock-free "not allowed" look for chips). */
export const BLOCKED: ChipLook = { tone: "default", icon: Ban, label: "readOnly" };

export const PROMOTION_KIND_KEY: Readonly<Record<PromotionKind, CommonKey>> = {
  announcement_bar: "kindAnnouncementBar",
  pricing_callout: "kindPricingCallout",
  page_banner: "kindPageBanner",
};

/** The stored states in the order a list filter offers them. */
export const PROMOTION_STATES_IN_ORDER: readonly PromotionShownState[] = [
  "draft",
  "submitted",
  "scheduled",
  "live",
  "paused",
  "ended",
];

export * from "./values.function.ts";
