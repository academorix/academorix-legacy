import {
  ADD_ONS,
  ADD_ON_IDS,
  ADD_ON_NOT_AVAILABLE_MESSAGE,
  addOnStartBlock,
  type AddOnEnvConfig,
  type AddOnId,
  type AddOnStoreStatus,
  type AvailabilityBook,
} from "@academorix/domain";

/*
 * Starting an add-on for an academy, the pure part (CTO 28 Nov: the Ads connector is off sale until
 * it connects something; ACA-2971, CTO 1 Dec: never sell what this environment can't deliver). An
 * add-on is never STARTED for an academy that does not already hold it, whatever the source (a
 * purchase, an order form, an operator grant or a trial would give nothing that works), while
 *
 * - the catalogue marks it Coming (`launchState` soon / after_launch): `tenancy_add_on_not_launched`;
 * - the environment the server runs in is not configured to run it (`envConfig()`, the same list
 *   the Apps store reads there; Own WhatsApp number in production until its number is set):
 *   `tenancy_add_on_not_available`, "This add-on isn't available yet."
 *
 * Both are the domain's one rule (`addOnStartBlock`, add-on-availability.ts), which every entry
 * point asks before any charge or entitlement: `startAddOn` (add-ons.ts) itself, the purchase before
 * the charge (add-on-purchase.ts), the trial (add-on-trial-rule.ts), checkout's stacking quote
 * (`quotedAdding`) and the Ops grant (support ops-add-ons-rule.ts). An academy that already holds it
 * keeps it: the running stretch goes on, a replay or a renewal of it is allowed, and nothing here
 * ends it (no silent removal). The rule reads code only, so no request field can lift it.
 */

/** The stable code a start is refused with. */
export type StartRefusal = "tenancy_add_on_not_launched" | "tenancy_add_on_not_available";

/**
 * Why this start is refused, or null.
 *
 * @param input.addOn - The price book id (checked against the catalogue by the caller).
 * @param input.holding - The academy has a running stretch of the add-on.
 * @param input.config - This environment's configuration (`envConfig()` on the server).
 * @param input.addOns - The price book to read (a test's copy); the code's by default.
 * @returns The stable refusal code, or null when it may start.
 */
export function startRefusal(input: {
  addOn: AddOnId;
  holding: boolean;
  config: AddOnEnvConfig;
  addOns?: AvailabilityBook;
}): StartRefusal | null {
  const block = addOnStartBlock(input);
  if (block === "coming") return "tenancy_add_on_not_launched";
  if (block === "not_configured") return "tenancy_add_on_not_available";
  return null;
}

/**
 * Why an academy's OWN start (its purchase on the Billing page, its trial) is refused, or null
 * (ACA-2971 s2, the adversarial wave). It is `startRefusal` first, then the Apps store's status of
 * the add-on in this environment (`storeStatusHere`, add-on-install.ts: its Ops chip and its pilot
 * switch, the one status source the console's install already reads): what the store shows Coming
 * here (Payroll and WPS, the Branded store app or Wearables while their switch is off in
 * production, or an add-on whose Ops chip says Coming) is not started by the academy itself through
 * the trial or the Billing page either. An academy that already holds it keeps it, as above.
 *
 * Only these self-serve paths read the store: an Ops grant is an operator's decision on its own
 * grantable list (support ops-add-ons-rule.ts), and the internal `startAddOn` reads code only.
 *
 * @param input.storeStatus - The store's status here, or null when the store does not list it.
 * @returns The stable refusal code, or null when the academy may start it.
 */
export function selfServeStartRefusal(input: {
  addOn: AddOnId;
  holding: boolean;
  config: AddOnEnvConfig;
  storeStatus: AddOnStoreStatus | null;
  addOns?: AvailabilityBook;
}): StartRefusal | null {
  const base = startRefusal(input);
  if (base !== null || input.holding) return base;
  return input.storeStatus === "coming" ? "tenancy_add_on_not_available" : null;
}

/**
 * The refusal's sentence: the add-on is not on sale yet (Coming), or this environment can't run it.
 *
 * @param addOn - The refused add-on.
 * @param refusal - The refusal `startRefusal` answered.
 * @returns The plain sentence the caller sees.
 */
export const startRefusalMessage = (addOn: AddOnId, refusal: StartRefusal): string =>
  refusal === "tenancy_add_on_not_available"
    ? ADD_ON_NOT_AVAILABLE_MESSAGE
    : `${ADD_ONS[addOn].name} is not on sale yet (Coming); an academy that already has it keeps it`;

/**
 * The add-ons named as about to be bought (checkout's `adding`) that are quoted: an add-on that may
 * not be started here (Coming, or not configured in this environment) cannot be bought, so it is
 * never quoted "at checkout" (checkout shows it Coming instead). The add-ons an academy already
 * runs are not filtered here: a holder keeps it, and pays for it.
 *
 * @param adding - The ids named in the request (unknown ids are left for the endpoint to refuse).
 * @param config - This environment's configuration (`envConfig()` on the server).
 * @param addOns - The price book to read (a test's copy); the code's by default.
 * @returns The ids to quote, in the order given.
 */
export function quotedAdding(
  adding: readonly string[],
  config: AddOnEnvConfig,
  addOns?: AvailabilityBook,
): string[] {
  return adding.filter(
    (id) =>
      !ADD_ON_IDS.some(
        (a) => a === id && startRefusal({ addOn: a, holding: false, config, addOns }) !== null,
      ),
  );
}
