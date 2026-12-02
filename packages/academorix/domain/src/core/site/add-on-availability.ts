import { INTEGRATIONS } from "../integrations";
import { ADD_ONS, type AddOnDefinition, type AddOnId } from "../billing/pricing-catalogue";

/*
 * Whether an add-on can be bought today, and whether what it sells works (CTO 28 Nov: the Ads
 * connector is off sale until it connects something; ACA-1416 is the connector itself).
 *
 * One source: `ADD_ONS[id].launchState` in pricing-catalogue.ts. `live` is on sale; `soon` and
 * `after_launch` are Coming: shown with a Coming chip, never priced as a purchase, never started
 * by tenancy for an academy that does not already hold it; `unlisted` is never shown. Every
 * surface reads it through these helpers or through the same field: the landing pricing page and
 * add-on pages, the Ops calculator and price pages, tenancy's add-on start and trial rules, the
 * app gate and the website catalogue wire.
 *
 * "Works" is read from code, not from a promise. `ADD_ON_DELIVERY` says how each add-on is
 * delivered. One delivered through outside connectors works only while at least one of them is a
 * registered, connectable integration (`INTEGRATIONS`, not `soon`). A connector that runs only on
 * local fake providers or in test mode (the ACA-1416 ads connector until its DPIA is signed and a
 * real adapter is wired) is not registered there, so it does not count. The guard
 * (`addOnsSoldButNotWorking`, add-on-availability.test.ts) fails when an add-on that delivers
 * nothing is put back on sale.
 */

/** What a visitor or an academy is told: on sale, Coming, or not shown at all. */
export type AddOnAvailability = "available" | "coming" | "unlisted";

/** The part of a catalogue these rules read (the code book, or a copy a test changes). */
export type AvailabilityBook = Readonly<
  Record<AddOnId, Pick<AddOnDefinition, "launchState" | "perPlan">>
>;

/** The add-on's availability from its launch state. */
export function addOnAvailability(
  id: AddOnId,
  addOns: AvailabilityBook = ADD_ONS,
): AddOnAvailability {
  const s = addOns[id].launchState;
  if (s === "live") return "available";
  return s === "unlisted" ? "unlisted" : "coming";
}

/** True while the add-on is Coming: shown, not sold. */
export const isAddOnComing = (id: AddOnId, addOns: AvailabilityBook = ADD_ONS): boolean =>
  addOnAvailability(id, addOns) === "coming";

/*
 * Whether an environment is configured to run an add-on (landing truth, ACA-2971; CTO 1 Dec 2026,
 * lt5). Each environment reads its OWN configuration: the Apps store and the console's server
 * (`addOnStoreStatus`, tenancy's add-on install) answer for the environment they run in, so
 * staging, which has Meta's test WhatsApp number, can install Own WhatsApp number for testing. The
 * public landing always reads PRODUCTION's (`NOT_CONFIGURED_ADD_ONS`): it sells what production
 * runs.
 *
 * The values are the ones `services/platform/service-kit/env-config.ts` selects per environment: the constants below
 * live here and env-config.ts imports them, so the services, the store and the landing read one
 * source, never a copy. An add-on not configured where it is read stays listed with its price
 * (owner decision) and reads Coming there.
 */

/**
 * The environments whose provider values differ, as `services/platform/service-kit/env-config.ts` selects them:
 * `production`, and `staging` for every other cloud environment (staging, staging-aws, dev,
 * previews). A local run and `encore test` have no provider values at all (env-config's sandbox).
 */
export type ProviderEnv = "staging" | "production";

/** Every provider environment, in the order the parity tests walk them. */
export const PROVIDER_ENVS = ["staging", "production"] as const satisfies readonly ProviderEnv[];

/**
 * WhatsApp Cloud API Phone Number IDs (public Meta ids, not secrets), per environment; read by
 * `services/platform/service-kit/env-config.ts` (`whatsapp.phoneNumberId`). Staging is Meta's test number (owner,
 * 27 Nov). Production stays "" ("not configured") until the real number is registered.
 */
export const WHATSAPP_PHONE_NUMBER_ID: Readonly<Record<ProviderEnv, string>> = {
  staging: "1544926162031118",
  production: "",
};

/**
 * The part of an environment's configuration the add-on rules read: a slice of env-config's
 * `EnvConfig`, so a service passes `envConfig()` itself.
 */
export interface AddOnEnvConfig {
  readonly whatsapp: { readonly phoneNumberId: string };
}

/** An environment's add-on configuration, from the per-environment values above. */
export function addOnEnvConfig(env: ProviderEnv): AddOnEnvConfig {
  return { whatsapp: { phoneNumberId: WHATSAPP_PHONE_NUMBER_ID[env] } };
}

/**
 * The provider environment of an app environment (`production` | `staging` | `development`, the
 * store's and the console's `NEXT_PUBLIC_APP_ENV`): production's for production, staging's for
 * every other, as env-config.ts selects them. Never a check in a screen: the store and the
 * console's server ask here.
 */
export const providerEnvOf = (appEnv: string): ProviderEnv =>
  appEnv === "production" ? "production" : "staging";

/** Production's add-on configuration: what the public landing reads, whatever the environment. */
export const PRODUCTION_ADD_ON_CONFIG: AddOnEnvConfig = addOnEnvConfig("production");

/**
 * What each add-on needs configured to run, as a check of the environment's configuration. Own
 * WhatsApp number: a WhatsApp phone number id. An add-on not listed needs nothing here.
 */
const ADD_ON_NEEDS: Readonly<Partial<Record<AddOnId, (c: AddOnEnvConfig) => boolean>>> = {
  whatsapp_number: (c) => c.whatsapp.phoneNumberId !== "",
};

/** The add-ons on sale an environment is not configured to run, in the price book's order. */
export function notConfiguredAddOns(config: AddOnEnvConfig): AddOnId[] {
  return (Object.keys(ADD_ONS) as AddOnId[]).filter((id) => {
    const needs = ADD_ON_NEEDS[id];
    return needs !== undefined && !needs(config);
  });
}

/**
 * The add-ons on sale that PRODUCTION cannot run yet (Own WhatsApp number: no production
 * `WHATSAPP_PHONE_NUMBER_ID`). The public landing reads this list in every environment (its
 * `statusOf`), and its guard (apps/academorix/landing `scripts/live-claims.test.mjs`) holds it against the
 * production values. It empties itself once production's value is set.
 */
export const NOT_CONFIGURED_ADD_ONS: readonly AddOnId[] =
  notConfiguredAddOns(PRODUCTION_ADD_ON_CONFIG);

/**
 * True for an add-on the given environment is not configured to run: Coming there. The default is
 * production's configuration, the landing's; the store and the console's server pass their own.
 */
export const isAddOnNotConfigured = (
  id: string | null | undefined,
  config: AddOnEnvConfig = PRODUCTION_ADD_ON_CONFIG,
): boolean =>
  typeof id === "string" && (notConfiguredAddOns(config) as readonly string[]).includes(id);

/*
 * Starting an add-on for an academy (ACA-2971, CTO 1 Dec 2026: never sell what we can't deliver).
 * The ONE rule every entry point asks before any charge, entitlement, quote acceptance or state
 * change: tenancy's `startAddOn` (the entitlement store) and, ahead of it, the add-on purchase
 * (before the charge), the trial, the console install, checkout's stacking quote and the Ops
 * grant. An add-on is not started for an academy that does not already hold it while it is
 * Coming in the price book (`isAddOnComing`) or while the environment the server runs in is not
 * configured to run it (`isAddOnNotConfigured` with that environment's own configuration, the
 * same list the Apps store reads there through `storeAddOnConfig`): Own WhatsApp number in
 * production until its number is set, while staging, with Meta's test number, can start it.
 *
 * An academy that already holds the add-on keeps it (CTO 28 Nov, no silent removal): a replay or
 * a renewal of its running stretch is not refused here. The rule reads code only (the price book
 * and the environment's configuration), so no request field can lift it, and the caller passes
 * its environment's configuration: there is no default that would forget it.
 */

/** Why an add-on may not be started here: Coming in the price book, or not configured here. */
export type AddOnStartBlock = "coming" | "not_configured";

/**
 * Why this academy may not start `addOn` now, or null when it may.
 *
 * @param input.addOn - The price book id, already checked against the catalogue by the caller.
 * @param input.holding - The academy has a running stretch of the add-on (it keeps it).
 * @param input.config - The configuration of the environment the caller runs in (`envConfig()`).
 * @param input.addOns - The price book to read (a test's copy); the code's by default.
 * @returns `coming`, `not_configured`, or null.
 */
export function addOnStartBlock(input: {
  addOn: AddOnId;
  holding: boolean;
  config: AddOnEnvConfig;
  addOns?: AvailabilityBook;
}): AddOnStartBlock | null {
  if (input.holding) return null;
  if (isAddOnComing(input.addOn, input.addOns)) return "coming";
  if (isAddOnNotConfigured(input.addOn, input.config)) return "not_configured";
  return null;
}

/** The plain sentence an add-on this environment can't run is refused with (ACA-2971). */
export const ADD_ON_NOT_AVAILABLE_MESSAGE = "This add-on isn't available yet.";

/** An entry of the integrations registry, as far as these rules read it (`INTEGRATIONS`). */
export interface RegisteredIntegration {
  id: string;
  /** Listed so the academy sees the roadmap; nothing to connect yet. */
  soon?: boolean;
}

/** How an add-on is delivered once an academy has it. */
export type AddOnDelivery =
  /** Academorix's own services and accounts deliver it: nothing for the academy to connect. */
  | { by: "academorix" }
  /** People deliver it (support, onboarding). */
  | { by: "people" }
  /**
   * It works only through outside connectors the academy connects. At least one of the named ids
   * must be a registered, connectable integration (`INTEGRATIONS`, not `soon`).
   */
  | { by: "connector"; integrations: readonly string[] };

const OWN: AddOnDelivery = { by: "academorix" };
const PEOPLE: AddOnDelivery = { by: "people" };

/** How each add-on is delivered (every catalogue add-on has an entry: the type says so). */
export const ADD_ON_DELIVERY: Readonly<Record<AddOnId, AddOnDelivery>> = {
  basic_look: OWN,
  e_signatures: OWN,
  own_domain: OWN,
  white_label: OWN,
  email_sender: OWN,
  whatsapp_number: OWN,
  payroll: OWN,
  live_streaming: OWN,
  developer_api: OWN,
  branded_app: PEOPLE,
  // Reports trial bookings and leads to the academy's own ad accounts. None of these is in
  // INTEGRATIONS yet: the ACA-1416 connector runs on local fakes only, behind a flag that is off in
  // production, until its DPIA is signed. Register the first real one there to put it back on sale.
  ads_connector: {
    by: "connector",
    integrations: ["meta_ads", "google_ads", "snapchat_ads", "tiktok_ads"],
  },
  extra_academy: OWN,
  extra_branch: OWN,
  extra_staff_login: OWN,
  premium_support: PEOPLE,
  guided_onboarding: PEOPLE,
  identity_checks: OWN,
  background_checks: OWN,
  wearables: { by: "connector", integrations: ["footbar"] },
  // ACA-1334: Academorix's own service, included on every plan from Starter up.
  planner: OWN,
  sms_sender_ae: OWN,
  sms_sender_sa: OWN,
  // ACA-754 / ACA-3030: Shop, Showcase and Workforce on sale (`live`, owner 2 Dec); video analysis Coming. Each is Academorix's own module.
  shop: OWN,
  showcase: OWN,
  operations: OWN,
  video_analysis: OWN,
};

/** Does what the add-on sells work today? Only a connector add-on can say no. */
export function addOnWorks(
  id: AddOnId,
  integrations: readonly RegisteredIntegration[] = INTEGRATIONS,
): boolean {
  const d = ADD_ON_DELIVERY[id];
  if (d.by !== "connector") return true;
  return d.integrations.some((x) => integrations.some((i) => i.id === x && i.soon !== true));
}

/** On sale and offered on at least one plan (priced, included or by contract). */
export function isAddOnSold(id: AddOnId, addOns: AvailabilityBook = ADD_ONS): boolean {
  return (
    addOnAvailability(id, addOns) === "available" &&
    Object.values(addOns[id].perPlan).some((on) => on.kind !== "not_sold")
  );
}

/** The add-ons on sale that deliver nothing yet. Must be empty: each one is to be marked Coming. */
export function addOnsSoldButNotWorking(
  addOns: AvailabilityBook = ADD_ONS,
  integrations: readonly RegisteredIntegration[] = INTEGRATIONS,
): AddOnId[] {
  const ids = Object.keys(ADD_ON_DELIVERY).filter((k): k is AddOnId => k in addOns);
  return ids.filter((id) => isAddOnSold(id, addOns) && !addOnWorks(id, integrations));
}
