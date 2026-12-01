import { INTEGRATIONS } from "./integrations";
import { ADD_ONS, type AddOnDefinition, type AddOnId } from "./pricing-catalogue";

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

/**
 * The add-ons on sale that production cannot run yet, because their production configuration is
 * not set (landing truth, ACA-2971, CTO 1 Dec 2026). Own WhatsApp number: `WHATSAPP_PHONE_NUMBER_ID`
 * has no production value in `services/lib/env-config.ts`. Each stays listed with its price (owner
 * decision) and reads Coming wherever a status is decided: the landing (`statusOf`), the Apps store
 * and the console's server (`addOnStoreStatus`), so nothing offers or installs what production
 * cannot deliver. The landing's guard (apps/web `scripts/live-claims.test.mjs`) holds this list
 * against the production values. Take an id off once its production value is set.
 */
export const NOT_CONFIGURED_ADD_ONS: readonly AddOnId[] = ["whatsapp_number"];

/** True for an add-on on `NOT_CONFIGURED_ADD_ONS`: Coming until production is configured for it. */
export const isAddOnNotConfigured = (id: string | null | undefined): boolean =>
  typeof id === "string" && (NOT_CONFIGURED_ADD_ONS as readonly string[]).includes(id);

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
  sms_sender_ae: OWN,
  sms_sender_sa: OWN,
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
