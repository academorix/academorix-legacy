/*
 * Media day (MD-11, ACA-1130): the family app page. The pure half, no I/O, shared by the mobile
 * screen and its tests: it turns the server's answer (the family's portraits and each child's AI
 * portrait consent) into what the page shows: the sections, one card per portrait with its words,
 * image and buttons, the consent rows and the empty state.
 *
 * Rules (on top of the review rules in `mediaday-review.ts` and the mark in `mediaday-mark.ts`):
 *   - The page lists only what a family may see: a portrait the coach has passed (`awaiting_family`,
 *     `approved`, `declined`). Anything else in the answer is dropped, never shown.
 *   - The buttons are the server's offered actions (`actions`, from `portraitReviewActionsFor`),
 *     narrowed to the family's own two: never recomputed here. On an approved portrait the decline
 *     reads as taking the approval back.
 *   - Every button asks first. Declining or taking back says the portrait and every copy go, and
 *     cannot be undone; approving says where the academy may show it.
 *   - The image shows only while the portrait carries the AI-made mark, still exists (not declined)
 *     and the server signed a link for it. No mark, no image: the card says why.
 *   - Words are catalogue keys (en, ar, ru …); a status carries a tone and the words, so colour is
 *     never the only signal.
 *   - A child whose AI portrait consent does not stand gets a consent row; it opens the consent screen
 *     only when the server says this caller may change that consent (`canEdit`).
 */

import {
  isPortraitMarked,
  PORTRAIT_MARK_LABEL_KEY,
  type PortraitProvenance,
} from "./mediaday-mark";
import type { PortraitReviewAction, PortraitReviewStatus, PortraitUse } from "./mediaday-review";

/** One portrait as a family endpoint sends it (the caller's own child, or themself as an adult). */
export interface FamilyPortraitView {
  id: string;
  athleteId: string;
  /** The child's name as the family knows it: used in the image's alt text and the card label. */
  athleteName: string;
  status: PortraitReviewStatus;
  /** The AI-made mark and its provenance (MD-6); null when the service could not attach it. */
  mark: PortraitProvenance | null;
  /** A short-lived signed image link, only when `portraitImageSignableFor` allowed it. */
  resultUrl: string | null;
  /** The actions the server offers this caller now (`portraitReviewActionsFor`). */
  actions: readonly PortraitReviewAction[];
  /** Where it may be used now (`portraitUseFor`), the server's answer. */
  use: PortraitUse;
  /** When the coach passed it to the family (ISO). */
  sharedAt: string | null;
  /** When the family approved or declined it (ISO). */
  decidedAt: string | null;
}

/** One child's AI portrait consent as the server answers it. */
export interface FamilyPortraitConsent {
  athleteId: string;
  athleteName: string;
  /** The AI portrait consent stands now. */
  aiPortrait: boolean;
  /** This caller may change that consent (a guardian, or the adult athlete themself). */
  canEdit: boolean;
}

export type FamilyPortraitSectionKey = "to_decide" | "approved" | "declined";
export type FamilyPortraitTone = "waiting" | "done" | "removed";
export type FamilyPortraitAction = Extract<
  PortraitReviewAction,
  "family_approve" | "family_decline"
>;

export interface FamilyPortraitConfirm {
  titleKey: string;
  bodyKey: string;
  confirmKey: string;
  cancelKey: string;
}

export interface FamilyPortraitButton {
  action: FamilyPortraitAction;
  labelKey: string;
  /** Deletes the portrait: shown as a danger button, confirmed with a warning haptic. */
  destructive: boolean;
  confirm: FamilyPortraitConfirm;
}

export interface FamilyPortraitCard {
  id: string;
  athleteId: string;
  athleteName: string;
  status: PortraitReviewStatus;
  statusKey: string;
  tone: FamilyPortraitTone;
  /** Accessible label of the whole card: `{name}` and `{status}` (the translated status words). */
  labelKey: string;
  /** The image, or null (declined, no mark or no signed link). */
  image: { url: string; altKey: string } | null;
  /** The AI-made mark label, shown on every card that has an image or could get one. */
  markKey: typeof PORTRAIT_MARK_LABEL_KEY | null;
  /** A line under the card when there is no image (deleted, or refused for want of the mark). */
  noteKey: string | null;
  /** Where the academy may show it (approved only). */
  useKeys: string[];
  buttons: FamilyPortraitButton[];
}

export interface FamilyPortraitSection {
  key: FamilyPortraitSectionKey;
  titleKey: string;
  cards: FamilyPortraitCard[];
}

export interface FamilyConsentRow {
  athleteId: string;
  athleteName: string;
  labelKey: string;
  /** Opens the consent screen; null when another guardian manages this consent. */
  openKey: string | null;
  hintKey: string | null;
}

export interface FamilyMediaDayPage {
  titleKey: string;
  /** Non-empty sections only, in reading order. */
  sections: FamilyPortraitSection[];
  consentRows: FamilyConsentRow[];
  /** Shown when there is no portrait at all; null otherwise. */
  empty: { titleKey: string; bodyKey: string; kind: "consent_needed" | "none_yet" } | null;
  /** Portraits waiting for this caller's answer (a tab badge). */
  waiting: number;
}

const K = "mediaday.family";

/** The statuses a family may see, in section order. */
const SECTION_OF: Readonly<Partial<Record<PortraitReviewStatus, FamilyPortraitSectionKey>>> = {
  awaiting_family: "to_decide",
  approved: "approved",
  declined: "declined",
};

const SECTION_TITLE: Readonly<Record<FamilyPortraitSectionKey, string>> = {
  to_decide: `${K}.section.toDecide`,
  approved: `${K}.section.approved`,
  declined: `${K}.section.declined`,
};

const SECTION_ORDER: readonly FamilyPortraitSectionKey[] = ["to_decide", "approved", "declined"];

const STATUS: Readonly<
  Partial<Record<PortraitReviewStatus, { key: string; tone: FamilyPortraitTone }>>
> = {
  awaiting_family: { key: `${K}.status.awaiting`, tone: "waiting" },
  approved: { key: "mediaday.review.status.approved", tone: "done" },
  declined: { key: "mediaday.review.status.declined", tone: "removed" },
};

const CANCEL = `${K}.confirm.cancel`;

/** Is this status one a family may see? */
export const familySeesPortrait = (status: PortraitReviewStatus): boolean => !!SECTION_OF[status];

/** The family's buttons for one portrait: the server's offer, narrowed and worded. */
export function familyPortraitButtons(view: FamilyPortraitView): FamilyPortraitButton[] {
  const offered = new Set(view.actions);
  const buttons: FamilyPortraitButton[] = [];
  if (offered.has("family_approve") && view.status === "awaiting_family") {
    buttons.push({
      action: "family_approve",
      labelKey: "mediaday.review.action.familyApprove",
      destructive: false,
      confirm: {
        titleKey: `${K}.confirm.approve.title`,
        bodyKey: `${K}.confirm.approve.body`,
        confirmKey: `${K}.confirm.approve.confirm`,
        cancelKey: CANCEL,
      },
    });
  }
  if (offered.has("family_decline") && view.status !== "declined") {
    const takingBack = view.status === "approved";
    buttons.push({
      action: "family_decline",
      labelKey: takingBack ? `${K}.action.withdraw` : "mediaday.review.action.familyDecline",
      destructive: true,
      confirm: {
        titleKey: takingBack ? `${K}.confirm.withdraw.title` : `${K}.confirm.decline.title`,
        bodyKey: `${K}.confirm.remove.body`,
        confirmKey: takingBack ? `${K}.confirm.withdraw.confirm` : `${K}.confirm.decline.confirm`,
        cancelKey: CANCEL,
      },
    });
  }
  return buttons;
}

/** One card, or null for a portrait the family must not see. */
export function familyPortraitCard(view: FamilyPortraitView): FamilyPortraitCard | null {
  const status = STATUS[view.status];
  if (!status) return null;
  const marked = isPortraitMarked(view);
  const removed = view.status === "declined";
  const image =
    !removed && marked && view.resultUrl
      ? { url: view.resultUrl, altKey: "mediaday.mark.alt" }
      : null;
  let noteKey: string | null = null;
  if (removed) noteKey = `${K}.declinedNote`;
  else if (!marked) noteKey = "mediaday.mark.refused";
  const useKeys: string[] = [];
  if (view.status === "approved") {
    if (view.use.academy) useKeys.push("mediaday.review.use.academy");
    useKeys.push(view.use.public ? "mediaday.review.use.public" : "mediaday.review.use.notPublic");
  }
  return {
    id: view.id,
    athleteId: view.athleteId,
    athleteName: view.athleteName,
    status: view.status,
    statusKey: status.key,
    tone: status.tone,
    labelKey: `${K}.cardLabel`,
    image,
    markKey: !removed && marked ? PORTRAIT_MARK_LABEL_KEY : null,
    noteKey,
    useKeys,
    buttons: familyPortraitButtons(view),
  };
}

const time = (iso: string | null): number => (iso ? Date.parse(iso) || 0 : 0);

/**
 * The whole page. Waiting portraits oldest first (nothing waits longest unseen); decided ones newest
 * decision first. Consent rows follow the order the server sent the children in.
 */
export function familyMediaDayPage(input: {
  portraits: readonly FamilyPortraitView[];
  consents: readonly FamilyPortraitConsent[];
}): FamilyMediaDayPage {
  const bySection = new Map<
    FamilyPortraitSectionKey,
    { view: FamilyPortraitView; card: FamilyPortraitCard }[]
  >();
  for (const view of input.portraits) {
    const section = SECTION_OF[view.status];
    const card = familyPortraitCard(view);
    if (!section || !card) continue;
    const list = bySection.get(section) ?? [];
    list.push({ view, card });
    bySection.set(section, list);
  }
  const sections: FamilyPortraitSection[] = [];
  for (const key of SECTION_ORDER) {
    const list = bySection.get(key);
    if (!list?.length) continue;
    const sorted =
      key === "to_decide"
        ? [...list].sort((a, b) => time(a.view.sharedAt) - time(b.view.sharedAt))
        : [...list].sort((a, b) => time(b.view.decidedAt) - time(a.view.decidedAt));
    sections.push({ key, titleKey: SECTION_TITLE[key], cards: sorted.map((x) => x.card) });
  }

  const consentRows: FamilyConsentRow[] = input.consents
    .filter((c) => !c.aiPortrait)
    .map((c) => ({
      athleteId: c.athleteId,
      athleteName: c.athleteName,
      labelKey: `${K}.consent.prompt`,
      openKey: c.canEdit ? `${K}.consent.open` : null,
      hintKey: c.canEdit ? null : `${K}.consent.otherGuardian`,
    }));

  const waiting = sections.find((s) => s.key === "to_decide")?.cards.length ?? 0;
  let empty: FamilyMediaDayPage["empty"] = null;
  if (sections.length === 0) {
    const noneAgreed = input.consents.length > 0 && input.consents.every((c) => !c.aiPortrait);
    empty = noneAgreed
      ? {
          kind: "consent_needed",
          titleKey: `${K}.empty.consentNeeded.title`,
          bodyKey: `${K}.empty.consentNeeded.body`,
        }
      : {
          kind: "none_yet",
          titleKey: `${K}.empty.noneYet.title`,
          bodyKey: `${K}.empty.noneYet.body`,
        };
  }

  return { titleKey: `${K}.title`, sections, consentRows, empty, waiting };
}

/** Every catalogue key the family page uses, so a catalogue test can check each language has them. */
export const FAMILY_MEDIA_DAY_KEYS = [
  `${K}.title`,
  `${K}.section.toDecide`,
  `${K}.section.approved`,
  `${K}.section.declined`,
  `${K}.status.awaiting`,
  `${K}.cardLabel`,
  `${K}.declinedNote`,
  `${K}.action.withdraw`,
  `${K}.confirm.approve.title`,
  `${K}.confirm.approve.body`,
  `${K}.confirm.approve.confirm`,
  `${K}.confirm.decline.title`,
  `${K}.confirm.decline.confirm`,
  `${K}.confirm.withdraw.title`,
  `${K}.confirm.withdraw.confirm`,
  `${K}.confirm.remove.body`,
  `${K}.confirm.cancel`,
  `${K}.consent.prompt`,
  `${K}.consent.open`,
  `${K}.consent.otherGuardian`,
  `${K}.empty.noneYet.title`,
  `${K}.empty.noneYet.body`,
  `${K}.empty.consentNeeded.title`,
  `${K}.empty.consentNeeded.body`,
] as const;
