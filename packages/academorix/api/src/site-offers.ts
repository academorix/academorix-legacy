/**
 * The website's offers (sites revamp wave 3g, boards EditorSectionFees and EditorAnnouncementBar):
 * what the Choose offers drawer lists for the staff who may change fees. Served by `marketing`
 * (`GET /marketing/site/offers`), which asks `commerce` as the signed-in editor. Tenant and scope
 * come from the session; the visitor's side is `SiteLiveData` (`@academorix/domain`).
 *
 * The offers and camps a section shows are chosen in the draft itself (`SiteFeesSection.offers`,
 * `.camps`) and the announcement's dates and offer in `SiteAnnouncement` (`startsAt`, `endsAt`,
 * `offerRef`), all saved with the document, so there is no write here. A saved draft is refused
 * with `invalid_argument` when it holds an offer that has ended or is switched off ("this offer has
 * ended, remove it to save") and with `permission_denied` when someone who may not change fees
 * adds a new offer, plan or camp.
 */
import type { SiteOfferDiscount, SiteOfferScope, SiteOfferType } from "@academorix/domain";

/** `live` and `upcoming` can be chosen; `ended` and `off` (switched off, used up) cannot. */
export type SiteOfferChoiceStatus = "live" | "upcoming" | "ended" | "off";

/** One line of the drawer (staff view: it carries the name staff gave the discount). */
export interface SiteOfferChoiceView {
  /** `sibling` (the academy's sibling rule in Settings) or the discount's `dsc_…`. */
  ref: string;
  type: SiteOfferType;
  /** The name staff gave it; empty for the sibling rule (the site's words call it the sibling offer). */
  name: string;
  status: SiteOfferChoiceStatus;
  /** The sibling rule: basis points off the second child and off every child after. */
  siblings: { secondChildBps: number; thirdPlusBps: number } | null;
  /** A discount: a share in basis points or a fixed amount in minor units. Never a code. */
  discount: SiteOfferDiscount | null;
  /** `YYYY-MM-DD`, the academy's days; `endsOn` is the last day it is on. */
  startsOn: string | null;
  endsOn: string | null;
  appliesTo: {
    scope: SiteOfferScope;
    /** `programmes`: the groups it is limited to, as staff know them (staff view only). */
    names: readonly string[];
  };
}

/** A camp an offer can name (`prd_…`): chosen with the offers; its price comes from Finance. */
export interface SiteCampChoiceView {
  ref: string;
  name: string;
  amountMinor: number;
  currency: string;
}

export interface SiteOfferChoicesView {
  /**
   * False for staff who may not change offers: the drawer is closed and says why ("Only finance
   * staff can change offers"), but `offers` and `camps` still carry the public terms, read-only,
   * with no name staff gave (`name` is empty and `appliesTo.names` is empty).
   */
  allowed: boolean;
  /** How many offers and camps one fees section can show. */
  limits: { offers: number; camps: number };
  offers: readonly SiteOfferChoiceView[];
  camps: readonly SiteCampChoiceView[];
}

export interface SiteOffersApi {
  /** The Choose offers drawer (finance staff); everyone else gets `allowed: false` and the terms read-only. */
  siteOfferChoices(): Promise<SiteOfferChoicesView>;
}
