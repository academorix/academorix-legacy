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
  | "countryReview"
  | "flags"
  | "platformSettings"
  | "announcement"
  | "accessRequest"
  | "ownerEmail"
  | "live"
  | "suspend"
  | "reinstate"
  | "erasure"
  | "note";

const NEEDS: Readonly<Record<OpsAction, string>> = {
  // An academy's commercial state.
  trial: "billing",
  plan: "billing",
  credit: "billing",
  coupon: "billing",
  foundingOffer: "billing",
  countryReview: "billing",
  // What the platform does: flags (global, per academy, per user) and the platform status.
  flags: "platform_config",
  platformSettings: "platform_config",
  announcement: "platform_config",
  // Supporting an academy.
  accessRequest: "support",
  ownerEmail: "support",
  live: "support",
  suspend: "support",
  reinstate: "support",
  // Closing and erasing an academy whose agreement ended (ACA-2110), and its deletion confirmation.
  erasure: "support",
  note: "support",
};

/** The capability an action needs. */
export const capabilityFor = (action: OpsAction): string => NEEDS[action];

/** Whether an operator holding `caps` is offered `action`. */
export const canDo = (caps: readonly string[] | undefined, action: OpsAction): boolean =>
  (caps ?? []).includes(NEEDS[action]);
