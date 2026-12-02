/*
 * Which roster capability an action needs, for hiding what an operator can't do. Presentation
 * only: the server checks the roster on every write (support/authority.ts) and answers
 * `not_found` without the capability, whatever a screen shows.
 */

export type OpsAction =
  | "trial"
  | "plan"
  | "credit"
  | "coupon"
  | "foundingOffer"
  | "stackingException"
  | "countryReview"
  | "addOns"
  | "flags"
  | "platformSettings"
  | "announcement"
  | "accessRequest"
  | "ownerEmail"
  | "live"
  | "suspend"
  | "reinstate"
  | "erasure"
  | "note"
  | "safeguardingLead"
  | "dslRota"
  | "website";

const NEEDS: Readonly<Record<OpsAction, string>> = {
  // An academy's commercial state.
  trial: "billing",
  plan: "billing",
  credit: "billing",
  coupon: "billing",
  foundingOffer: "billing",
  // ACA-2492: excusing an academy from the add-on stacking comparison, or ending it.
  stackingException: "billing",
  countryReview: "billing",
  // Granting an academy a priced add-on, or ending a grant (ACA-2501).
  addOns: "billing",
  // What the platform does: flags (global, per academy, per user) and the platform status.
  flags: "platform_config",
  platformSettings: "platform_config",
  announcement: "platform_config",
  // The platform's website words and starter templates: edit, send for approval, approve (another
  // operator's change only: the server refuses the author), publish, retire.
  website: "website_content",
  // Supporting an academy.
  accessRequest: "support",
  ownerEmail: "support",
  live: "support",
  suspend: "support",
  reinstate: "support",
  // Closing and erasing an academy whose agreement ended (ACA-2110), and its deletion confirmation.
  erasure: "support",
  note: "support",
  // Confirming a safeguarding-lead change in a one-owner academy (ACA-2885 s2; the server also asks
  // for a fresh second factor and a reason).
  safeguardingLead: "support",
  // Clearing the safeguarding-routing dead-letter count after the replay (ACA-2960; the server also
  // asks for a fresh second factor and a reason).
  dslRota: "support",
};

/** The capability an action needs. */
export const capabilityFor = (action: OpsAction): string => NEEDS[action];

/** Whether an operator holding `caps` is offered `action`. */
export const canDo = (caps: readonly string[] | undefined, action: OpsAction): boolean =>
  (caps ?? []).includes(NEEDS[action]);
