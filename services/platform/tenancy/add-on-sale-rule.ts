import {
  ADD_ONS,
  ADD_ON_IDS,
  isAddOnComing,
  type AddOnId,
  type AvailabilityBook,
} from "@academorix/domain";

/*
 * Starting an add-on for an academy, the pure part (CTO 28 Nov: the Ads connector is off sale until
 * it connects something). An add-on the catalogue marks Coming (`launchState` soon / after_launch,
 * read through add-on-availability.ts) is never STARTED for an academy that does not already hold
 * it, whatever the source: a purchase, an order form, an operator grant or a trial would give
 * nothing that works. An academy that already holds it keeps it: the running stretch goes on, a
 * replay or a renewal of it is allowed, and nothing here ends it (no silent removal). The rule
 * reads the code catalogue only, so no request field can lift it.
 */

export type StartRefusal = "tenancy_add_on_not_launched";

/** Why this start is refused, or null. `holding`: the academy has a running stretch of the add-on. */
export function startRefusal(input: {
  addOn: AddOnId;
  holding: boolean;
  addOns?: AvailabilityBook;
}): StartRefusal | null {
  if (input.holding) return null;
  return isAddOnComing(input.addOn, input.addOns) ? "tenancy_add_on_not_launched" : null;
}

/** The refusal's sentence: the add-on's name and that it is not on sale yet. */
export const startRefusalMessage = (addOn: AddOnId): string =>
  `${ADD_ONS[addOn].name} is not on sale yet (Coming); an academy that already has it keeps it`;

/**
 * The add-ons named as about to be bought (checkout's `adding`) that are quoted: an add-on that is
 * Coming cannot be bought, so it is never quoted "at checkout" (checkout shows it Coming instead).
 * The add-ons an academy already runs are not filtered here: a holder keeps it, and pays for it.
 */
export function quotedAdding(adding: readonly string[], addOns?: AvailabilityBook): string[] {
  return adding.filter((id) => !ADD_ON_IDS.some((a) => a === id && isAddOnComing(a, addOns)));
}
