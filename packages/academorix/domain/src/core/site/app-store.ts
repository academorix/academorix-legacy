import type { IntegrationDefinition, IntegrationId } from "../integrations";
import { integrationById } from "../integrations";
import type { AddOnId } from "../billing/pricing-catalogue";

/*
 * The Apps store's categories (ACA-2603): the seven the Apps store board draws, in its order, as
 * ONE list. The store at apps.academorix.com, the landing and the console read this list and map
 * their own entries onto it: the console's integration categories (`INTEGRATIONS[].category`) and
 * the price book's add-ons each land on one category here.
 *
 * No words live here: the names and the one-line lede of each category are content in each
 * surface's language (the landing's documents, the console's i18n). A category is an id and the
 * address it is served at (`/category/<slug>` on the store host).
 *
 * Nothing here ranks, rates or counts installs: the catalogue holds no ratings, "popular" flags or
 * install counts, so none is modelled.
 */

export type AppStoreCategoryId =
  | "grow"
  | "money"
  | "brand"
  | "reach"
  | "pitch"
  | "developers"
  | "room";

export interface AppStoreCategory {
  id: AppStoreCategoryId;
  /** The address segment on the store host: `/category/<slug>`. Lower case, words joined by "-". */
  slug: string;
}

/** The seven categories, in the order the store lists them. */
export const APP_STORE_CATEGORIES: readonly AppStoreCategory[] = [
  { id: "grow", slug: "grow-your-academy" },
  { id: "money", slug: "run-the-money" },
  { id: "brand", slug: "your-brand" },
  { id: "reach", slug: "reach-families" },
  // Sport-agnostic (CTO ruling 2, 29 Nov): the sessions category is "Sessions and events" in every
  // surface, never a pitch word; the id stays a key only, never shown.
  { id: "pitch", slug: "sessions-and-events" },
  { id: "developers", slug: "for-developers" },
  { id: "room", slug: "room-and-support" },
];

export const APP_STORE_CATEGORY_IDS: readonly AppStoreCategoryId[] = APP_STORE_CATEGORIES.map(
  (c) => c.id,
);

export const appStoreCategoryById = (id: string | null | undefined): AppStoreCategory | null =>
  APP_STORE_CATEGORIES.find((c) => c.id === id) ?? null;

export const appStoreCategoryBySlug = (slug: string | null | undefined): AppStoreCategory | null =>
  APP_STORE_CATEGORIES.find((c) => c.slug === slug) ?? null;

/**
 * The console mapping: each integration category of the console's directory (`INTEGRATIONS`,
 * Settings → Connectors and Apps) on its store category.
 */
export const STORE_CATEGORY_OF_INTEGRATION_CATEGORY: Readonly<
  Record<IntegrationDefinition["category"], AppStoreCategoryId>
> = {
  payments: "money",
  finance: "money",
  messaging: "reach",
  scheduling: "pitch",
  performance: "pitch",
  developer: "developers",
};

/** The store category of one integration of the console's directory, or null for an unknown id. */
export function storeCategoryOfIntegration(id: IntegrationId | string): AppStoreCategoryId | null {
  const item = integrationById(id);
  return item ? STORE_CATEGORY_OF_INTEGRATION_CATEGORY[item.category] : null;
}

/**
 * The price book's add-ons on their store category. `null`: not an app of the store (a part of
 * every plan, such as the basic look and e-signatures, or capacity, such as an extra branch, which
 * the plan page sells).
 */
export const STORE_CATEGORY_OF_ADD_ON: Readonly<Record<AddOnId, AppStoreCategoryId | null>> = {
  basic_look: null,
  e_signatures: null,
  own_domain: "brand",
  white_label: "brand",
  email_sender: "brand",
  branded_app: "brand",
  whatsapp_number: "reach",
  sms_sender_ae: "reach",
  sms_sender_sa: "reach",
  payroll: "money",
  live_streaming: "pitch",
  wearables: "pitch",
  // ACA-1334: included on every plan from Starter up, so a part of the plan, not an app to buy.
  planner: null,
  developer_api: "developers",
  ads_connector: "grow",
  guided_onboarding: "grow",
  premium_support: "room",
  identity_checks: "room",
  background_checks: "room",
  extra_academy: null,
  extra_branch: null,
  extra_staff_login: null,
  // ACA-754: Coming add-ons with no store row yet (the store files them once they have one).
  shop: null,
  showcase: null,
  operations: null,
  video_analysis: null,
};

/** The store category of an add-on, or null when the add-on is not an app of the store. */
export const storeCategoryOfAddOn = (id: AddOnId): AppStoreCategoryId | null =>
  STORE_CATEGORY_OF_ADD_ON[id];
