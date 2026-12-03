import type { AcademyPlanId } from "../billing/academy-plans";
import { isAddOnComing, isAddOnNotConfigured, type AddOnEnvConfig } from "./add-on-availability";
import { ADD_ONS, type AddOnDefinition, type AddOnId } from "../billing/pricing-catalogue";

/*
 * Installing an app of the Apps store (ACA-2606, board AppsStore F4): the store's Install hands
 * off to the console at `/apps/<appId>`, and the console's drawer (Academy, Access, On) asks the
 * server, which decides with the rules below. Pure, so the server, the console, the store and the
 * tests read one answer:
 *
 *   address     the store's address segment of an add-on (`own-domain`) and back; the deep link
 *               carries this id and nothing else (no tenant, price, plan or permission);
 *   status      the one status source the landing's Coming badges use: the Ops status chip of the
 *               add-on's landing page (`/pricing/add-ons/<slug>`) when one is set, else the owner's
 *               Live list (every add-on page), else the price book's launch state; then the app's
 *               pilot switch (`ADD_ON_PILOT_SWITCH`), Coming wherever it is off. The server reads
 *               `addOnStoreStatus`; the store's test proves the landing's `addOnStatus` says the
 *               same for every add-on, chip and switch;
 *   offer       how the add-on stands on a plan, from the price book only (`ADD_ONS[].perPlan`):
 *               a price in integer minor units (flat, per unit, or both), included, sold under
 *               contract, or not sold. Only a positive price is an offer the drawer shows; anything
 *               else (contract, price on request) stays off the page;
 *   first month the first partial month, computed from the price and the day the server says it
 *               is (the invoice of the 1st carries it);
 *   decision    install (who may manage billing), request (staff who may not), or why neither;
 *               nothing paid is added while add-on billing is not ready (`ADD_ON_BILLING_READY`);
 *   switches    whether the store, the console's drawer and the install endpoints are open in
 *               production (`APPS_STORE_IN_PRODUCTION`, `appsStoreOpen`) and whether a paid add-on
 *               can be charged yet (`ADD_ON_BILLING_READY`);
 *   access      what each add-on reads, changes and never touches (the store's disclosure, written
 *               once here so the store page and the console drawer say the same thing).
 */

// ── the address ─────────────────────────────────────────────────────────────────────────────

/** The store's address segment of an add-on: `own_domain` → `own-domain`. */
export const storeAppIdOfAddOn = (id: AddOnId): string => id.replaceAll("_", "-");

const ADD_ON_IDS = Object.keys(ADD_ONS).filter((k): k is AddOnId => k in ADD_ONS);

/** A store app id as the deep link may carry it: lower case letters, digits and single dashes. */
export const STORE_APP_ID_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

/**
 * The add-on a store app id names, or null (a connection's slug, a typo, anything longer than 48
 * characters or written in any other shape). Never throws: the console says "not found" instead.
 */
export function addOnOfStoreAppId(raw: string | null | undefined): AddOnId | null {
  if (typeof raw !== "string" || raw.length > 48 || !STORE_APP_ID_PATTERN.test(raw)) return null;
  return ADD_ON_IDS.find((id) => storeAppIdOfAddOn(id) === raw) ?? null;
}

/** Where the console opens a connection of the store: a connector page, or a page of its own. */
export type StoreConnectionTarget =
  | { kind: "connector"; id: string }
  | { kind: "page"; path: string };

/**
 * The connections of the store whose console page is not the connector of the same id (ACA-2605
 * r5, CTO ruling 30 Nov: every app page hands off, free connections included). The console names
 * some connectors its own way (Google Calendar is `calendar`; Zapier and Webhooks and API share
 * `webhooks`; the accounting tools share `accounting`), and UAE PASS is linked by each member on
 * their own security page. Any other store id opens the connector of the same id (Stripe, Unifonic,
 * Twilio, Footbar, Resend). The deep link still carries the store's id and nothing else.
 */
const STORE_CONNECTION_CONSOLE: ReadonlyMap<string, StoreConnectionTarget> = new Map<
  string,
  StoreConnectionTarget
>([
  ["google-calendar", { kind: "connector", id: "calendar" }],
  ["webhooks-api", { kind: "connector", id: "webhooks" }],
  ["zapier", { kind: "connector", id: "webhooks" }],
  ["quickbooks", { kind: "connector", id: "accounting" }],
  ["xero", { kind: "connector", id: "accounting" }],
  ["odoo", { kind: "connector", id: "accounting" }],
  ["uae-pass", { kind: "page", path: "/me/security" }],
]);

/**
 * Where the console opens a store connection's hand-off (`/apps/<storeId>`): its connector page
 * (the console checks the id is one of its connectors) or a console page of its own. Only a store
 * app id is read; the page's path is this table's, never the address's.
 */
export function storeConnectionTarget(storeId: string): StoreConnectionTarget {
  return STORE_CONNECTION_CONSOLE.get(storeId) ?? { kind: "connector", id: storeId };
}

// ── the status ──────────────────────────────────────────────────────────────────────────────

/** What the store, the landing and the console say about an add-on's availability. */
export type AddOnStoreStatus = "live" | "beta" | "coming";

/** A status chip of the Ops status record (`website.status_chips`). */
export type StatusChipValue = "live" | "beta_invite" | "coming";

/**
 * The landing page (and so the Ops status chip) of each add-on that has one. The landing's
 * `ADDON_OF` (apps/academorix/landing addons-prices.ts) is the same mapping read the other way; a test in the
 * landing checks the two agree.
 */
export const ADD_ON_STATUS_SLUG: Readonly<Record<AddOnId, string | null>> = {
  basic_look: null,
  e_signatures: "e-signatures",
  own_domain: "own-domain",
  white_label: "white-label",
  email_sender: "email-sender",
  whatsapp_number: "whatsapp-number",
  payroll: "payroll-wps",
  live_streaming: "live-streaming",
  developer_api: "developer-api",
  branded_app: "store-app",
  ads_connector: "ads-connector",
  extra_academy: null,
  extra_branch: null,
  extra_staff_login: null,
  premium_support: null,
  guided_onboarding: null,
  identity_checks: null,
  background_checks: "background-check",
  wearables: null,
  // ACA-1334: included on every plan from Starter up; the landing has no add-on page for it.
  planner: null,
  sms_sender_ae: "sms-sender",
  sms_sender_sa: null,
  // ACA-754 entries, mapped to their landing pages since ACA-3144 (`ADDON_OF`): all four are Coming in
  // the price book, so `addOnStoreStatus` answers Coming before any Ops chip is read.
  shop: "shop",
  showcase: "showcase-studio",
  operations: "workforce",
  video_analysis: "video-analysis",
};

/** The Ops status chip key of an add-on's landing page, or null when it has none. */
export function addOnStatusChipKey(id: AddOnId): string | null {
  const slug = ADD_ON_STATUS_SLUG[id];
  return slug === null ? null : `/pricing/add-ons/${slug}`;
}

const isChip = (v: unknown): v is StatusChipValue =>
  v === "live" || v === "beta_invite" || v === "coming";

/**
 * The pilot switch of each add-on the store holds back with one (a key of `@academorix/api`
 * `FLAG_CATALOGUE`; CTO ruling 3, 29 Nov 2026): wherever it is off, the add-on is Coming, whatever
 * its landing answer, so it carries no price and can't be added or asked for. The store's
 * catalogue names the same switch on each row (apps/academorix/landing `catalogue-source.ts` `pilotFlag`), and the
 * store's test fails while the two differ. Payroll and WPS, Live streaming, the Branded store app
 * and the Ads connector have their own switches (off in production); Wearables reads the module
 * switch the console reads (`wearables`).
 */
export const ADD_ON_PILOT_SWITCH: Readonly<Partial<Record<AddOnId, string>>> = {
  payroll: "apps.payrollWps.live",
  live_streaming: "apps.liveStreaming.live",
  branded_app: "apps.brandedStoreApp.live",
  ads_connector: "apps.adsConnector.live",
  wearables: "wearables",
};

/** The add-on's pilot switch, or null when nothing but its landing answer decides. */
export const addOnPilotSwitch = (id: AddOnId): string | null => ADD_ON_PILOT_SWITCH[id] ?? null;

/**
 * An add-on's status. Order: Coming while the price book has it off sale (`isAddOnComing`) or
 * the environment it is read in is not configured for it (`isAddOnNotConfigured` with `config`, the
 * caller's own environment's configuration: `envConfig()` on the server, `addOnEnvConfig` of the
 * store's environment; ACA-2971 lt5), then the Ops status chip of its landing page when one is set, then the
 * owner's Live list (every add-on with a landing page, 16 Nov), then the price book's launch
 * state; then its pilot switch (`switchOn`: false wherever `addOnPilotSwitch` names a switch that
 * is off, true for an add-on with none), which makes it Coming. Null: unlisted, never shown. The
 * caller reads the switch (the server for the caller's academy, the store for where it is served)
 * and its environment's configuration, and must pass both: there is no default that would forget
 * either.
 */
export function addOnStoreStatus(
  id: AddOnId,
  chip: string | null,
  switchOn: boolean,
  config: AddOnEnvConfig,
): AddOnStoreStatus | null {
  const landing = addOnLandingStoreStatus(id, chip, config);
  if (landing === null) return null;
  return switchOn ? landing : "coming";
}

/** The landing's own answer for an add-on, before its pilot switch. */
function addOnLandingStoreStatus(
  id: AddOnId,
  chip: string | null,
  config: AddOnEnvConfig,
): AddOnStoreStatus | null {
  // An add-on the price book has off sale (the Ads connector, CTO 28 Nov) is Coming whatever its
  // Ops chip or switch says, first, as the landing's `statusOf` reads it: the server never offers
  // what the store shows as Coming. So is an add-on this environment is not configured for (Own
  // WhatsApp number in production, ACA-2971), as the store's `addOnStatus` reads it there.
  if (isAddOnComing(id) || isAddOnNotConfigured(id, config)) return "coming";
  if (ADD_ON_STATUS_SLUG[id] !== null) {
    if (isChip(chip)) return chip === "live" ? "live" : chip === "beta_invite" ? "beta" : "coming";
    return "live";
  }
  const state = ADD_ONS[id].launchState;
  if (state === "live") return "live";
  if (state === "soon" || state === "after_launch") return "coming";
  return null;
}

// ── the offer ───────────────────────────────────────────────────────────────────────────────

/** How an add-on stands on one plan, as the install drawer may show it. */
export type InstallOffer =
  /**
   * A price in integer minor units (AED), billed as the price book says: a flat `amountMinor` (0 for
   * an add-on billed only by use), and `perUnitMinor` for each unit past `includedUnits` (payroll
   * employees, connected athletes, checks). At least one of the two is positive.
   */
  | {
      kind: "price";
      currency: "AED";
      amountMinor: number;
      perUnitMinor: number | null;
      includedUnits: number | null;
      billing: AddOnDefinition["billing"];
      setupMinor: number | null;
    }
  /** The plan includes it: nothing to install, nothing to pay. */
  | { kind: "included" }
  /** No price the drawer can show (contract, price on request, a zero or broken amount). */
  | { kind: "unpriced" }
  /** Not sold on this plan; `minimumPlan` is the first plan that sells it. */
  | { kind: "not_sold"; minimumPlan: AcademyPlanId | null };

const positiveMinor = (n: number | undefined): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n > 0;

/** The add-on's offer on `plan`, from the price book only. */
export function installOffer(id: AddOnId, plan: AcademyPlanId): InstallOffer {
  const def = ADD_ONS[id];
  const on = def.perPlan[plan];
  if (on.kind === "included") return { kind: "included" };
  if (on.kind === "not_sold") return { kind: "not_sold", minimumPlan: def.minimumPlan };
  if (on.kind === "contract") return { kind: "unpriced" };
  const flat = on.amount.AED;
  const unit = on.perUnit?.AED;
  const flatOk = positiveMinor(flat);
  const unitOk = positiveMinor(unit);
  // A broken amount (negative, fractional) or nothing to charge at all is no price to show.
  if (!(flatOk || (flat === 0 && unitOk))) return { kind: "unpriced" };
  return {
    kind: "price",
    currency: "AED",
    amountMinor: flatOk ? flat : 0,
    perUnitMinor: unitOk ? unit : null,
    includedUnits:
      typeof on.includedUnits === "number" && on.includedUnits > 0 ? on.includedUnits : null,
    billing: def.billing,
    setupMinor: on.setup && positiveMinor(on.setup.AED) ? on.setup.AED : null,
  };
}

// ── the first partial month ─────────────────────────────────────────────────────────────────

const daysInMonthUtc = (d: Date): number =>
  new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();

/**
 * The first partial month of a monthly price started on `now`: the days left in the month (today
 * included) over the month's days, rounded half up to a whole minor unit. Only a price billed with
 * the plan's interval has one (a yearly or one-off price is billed whole); null otherwise.
 */
export function firstPartialMonthMinor(offer: InstallOffer, now: Date): number | null {
  if (offer.kind !== "price" || offer.billing !== "plan_interval" || offer.amountMinor <= 0)
    return null;
  const days = daysInMonthUtc(now);
  const left = days - now.getUTCDate() + 1;
  return Math.floor((offer.amountMinor * left + Math.floor(days / 2)) / days);
}

/** The invoice that carries the first partial month: the 1st of the next month (UTC, `YYYY-MM-DD`). */
export function firstInvoiceDate(now: Date): string {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return next.toISOString().slice(0, 10);
}

// ── the switches ────────────────────────────────────────────────────────────────────────────

/**
 * Whether the Apps store is open in production: the store's pages (apps/academorix/landing, `hosts.mjs` keeps the
 * same value, and its test checks it equals this one), the console's `/apps/<appId>` drawer and
 * Requests tab, and tenancy's install endpoints. OFF until the owner opens it with the visuals of
 * the published AppsStore boards. Staging, dev, previews and tests are always open.
 */
export const APPS_STORE_IN_PRODUCTION = false;

/** Whether the store's surfaces serve where `production` says the build or environment is. */
export function appsStoreOpen(
  production: boolean,
  inProduction: boolean = APPS_STORE_IN_PRODUCTION,
): boolean {
  return !production || inProduction;
}

/**
 * Whether a paid add-on added from the console is charged. OFF: tenancy's billing has no add-on
 * charge yet (no Stripe subscription item per purchased add-on, no first partial month on the
 * invoice of the 1st, nothing that keeps the charge in step with a plan change or an end), so an
 * install would turn on a paid app that no invoice carries. While it is off nobody adds or asks
 * for a paid app from the console (`billing_pending`), and the drawer never promises an invoice.
 * Turn it on only in the change that makes the charge, with its tests (ACA-2606 D1).
 */
export const ADD_ON_BILLING_READY = false;

// ── the decision ────────────────────────────────────────────────────────────────────────────

/** Why the drawer offers neither Install nor Request. */
export type InstallRefusal =
  | "coming"
  | "unlisted"
  | "included"
  | "not_sold"
  | "unpriced"
  | "running"
  | "not_staff"
  | "billing_pending";

export type InstallDecision =
  | { kind: "install" }
  | { kind: "request" }
  | { kind: "refused"; why: InstallRefusal };

/**
 * What the caller may do: `canManage` is the server's answer (`settings.billing.manage`), `isStaff`
 * whether they are staff at all, `billingReady` whether a paid add-on can be charged
 * (`ADD_ON_BILLING_READY`). A Coming or unlisted app is never offered, nor a plan that includes
 * it, does not sell it or has no price for it, nor an app already running, nor a paid app while
 * nothing would charge for it.
 */
export function installDecision(input: {
  status: AddOnStoreStatus | null;
  offer: InstallOffer;
  running: boolean;
  canManage: boolean;
  isStaff: boolean;
  billingReady: boolean;
}): InstallDecision {
  const refuse = (why: InstallRefusal): InstallDecision => ({ kind: "refused", why });
  if (input.status === null) return refuse("unlisted");
  if (input.status === "coming") return refuse("coming");
  if (input.running) return refuse("running");
  if (input.offer.kind !== "price") return refuse(input.offer.kind);
  if (!input.canManage && !input.isStaff) return refuse("not_staff");
  if (!input.billingReady) return refuse("billing_pending");
  return input.canManage ? { kind: "install" } : { kind: "request" };
}

/**
 * Whether the store may show an Install for an add-on on a plan: Live or Beta, priced, and only
 * while a paid app can be charged (`billingReady`, `ADD_ON_BILLING_READY` by default). The store
 * never offers what the console's drawer refuses: with billing not ready the drawer refuses every
 * paid app as `billing_pending`, so the store shows no Install (CTO ruling, 30 Nov; ACA-2605 r3).
 */
export function storeShowsInstall(
  status: AddOnStoreStatus | null,
  offer: InstallOffer,
  billingReady: boolean = ADD_ON_BILLING_READY,
): boolean {
  return billingReady && (status === "live" || status === "beta") && offer.kind === "price";
}

// ── what it reads and changes ───────────────────────────────────────────────────────────────

/**
 * The kinds of data an app's disclosure names. The words for each are each surface's own (the
 * store's catalogue in en and ar, the console's i18n); the ids are one list here.
 */
export type StoreDataKind =
  | "academy_name"
  | "academy_records"
  | "academy_address"
  | "ad_click_ids"
  | "api_records"
  | "app_listing"
  | "brand_look"
  | "busy_times"
  | "calendar_entries"
  | "card_numbers"
  | "check_result"
  | "check_subject"
  | "children_data"
  | "chosen_events"
  | "community_posts"
  | "domain_records"
  | "email_recipients"
  | "email_text"
  | "hashed_contacts"
  | "home_addresses"
  | "identity_document"
  | "imported_records"
  | "invoices"
  | "leads"
  | "medical"
  | "message_text"
  | "names"
  | "national_id_number"
  | "passwords"
  | "pay_runs"
  | "payer_billing"
  | "payments"
  | "phone_numbers"
  | "player_stats"
  | "powered_by"
  | "provider_account"
  | "safeguarding"
  | "sender_address"
  | "sender_name"
  | "staff_credentials"
  | "staff_pay"
  | "stream_video"
  | "support_conversations"
  | "verified_identity"
  | "wearable_sessions";

/* One entry per kind: the type makes the set name every kind, and only those. */
const DATA_KIND_SET: Readonly<Record<StoreDataKind, true>> = {
  academy_name: true,
  academy_records: true,
  academy_address: true,
  ad_click_ids: true,
  api_records: true,
  app_listing: true,
  brand_look: true,
  busy_times: true,
  calendar_entries: true,
  card_numbers: true,
  check_result: true,
  check_subject: true,
  children_data: true,
  chosen_events: true,
  community_posts: true,
  domain_records: true,
  email_recipients: true,
  email_text: true,
  hashed_contacts: true,
  home_addresses: true,
  identity_document: true,
  imported_records: true,
  invoices: true,
  leads: true,
  medical: true,
  message_text: true,
  names: true,
  national_id_number: true,
  passwords: true,
  pay_runs: true,
  payer_billing: true,
  payments: true,
  phone_numbers: true,
  player_stats: true,
  powered_by: true,
  provider_account: true,
  safeguarding: true,
  sender_address: true,
  sender_name: true,
  staff_credentials: true,
  staff_pay: true,
  stream_video: true,
  support_conversations: true,
  verified_identity: true,
  wearable_sessions: true,
};

/** Every kind, in the order written. */
export const STORE_DATA_KINDS: readonly StoreDataKind[] = Object.keys(DATA_KIND_SET).filter(
  (k): k is StoreDataKind => k in DATA_KIND_SET,
);

/** Reads / Changes / Never, as the store's app page and the console's drawer show it. */
export interface StoreDataAccess {
  reads: readonly StoreDataKind[];
  changes: readonly StoreDataKind[];
  never: readonly StoreDataKind[];
}

const NEVER_SHARED = ["card_numbers", "passwords"] as const;

/**
 * What each add-on of the store reads, changes and never touches. The store's catalogue
 * (apps/academorix/landing catalogue-source.ts) reads its add-on rows from here.
 */
export const ADD_ON_DATA_ACCESS = {
  own_domain: {
    reads: ["domain_records"],
    changes: ["academy_address"],
    never: [...NEVER_SHARED],
  },
  white_label: {
    reads: ["brand_look"],
    changes: ["powered_by"],
    never: [...NEVER_SHARED],
  },
  email_sender: {
    reads: ["domain_records"],
    changes: ["sender_address"],
    never: [...NEVER_SHARED],
  },
  whatsapp_number: {
    reads: ["phone_numbers", "message_text"],
    changes: [],
    never: [...NEVER_SHARED, "medical"],
  },
  payroll: {
    reads: ["staff_pay"],
    changes: ["pay_runs"],
    never: [...NEVER_SHARED, "medical"],
  },
  live_streaming: {
    reads: ["stream_video"],
    changes: ["community_posts"],
    never: [...NEVER_SHARED, "medical"],
  },
  developer_api: {
    reads: ["api_records"],
    changes: ["api_records"],
    never: [...NEVER_SHARED],
  },
  branded_app: {
    reads: ["brand_look", "academy_records"],
    changes: ["app_listing"],
    never: [...NEVER_SHARED],
  },
  ads_connector: {
    reads: ["hashed_contacts", "ad_click_ids"],
    changes: ["leads"],
    never: ["names", "children_data", "home_addresses"],
  },
  premium_support: {
    reads: ["support_conversations"],
    changes: [],
    never: [...NEVER_SHARED],
  },
  guided_onboarding: {
    reads: ["imported_records"],
    changes: ["academy_records"],
    never: [...NEVER_SHARED],
  },
  identity_checks: {
    reads: ["identity_document"],
    changes: ["check_result"],
    never: [...NEVER_SHARED],
  },
  background_checks: {
    reads: ["check_subject"],
    changes: ["staff_credentials"],
    never: [...NEVER_SHARED, "medical"],
  },
  wearables: {
    reads: ["provider_account", "wearable_sessions"],
    changes: ["player_stats"],
    never: [...NEVER_SHARED, "medical", "safeguarding"],
  },
  sms_sender_ae: {
    reads: ["phone_numbers", "message_text"],
    changes: ["sender_name"],
    never: [...NEVER_SHARED],
  },
  sms_sender_sa: {
    reads: ["phone_numbers", "message_text"],
    changes: ["sender_name"],
    never: [...NEVER_SHARED],
  },
} as const satisfies Partial<Record<AddOnId, StoreDataAccess>>;

/** The disclosure of an add-on, or null for one the store does not list. */
export function addOnDataAccess(id: AddOnId): StoreDataAccess | null {
  const table: Partial<Record<AddOnId, StoreDataAccess>> = ADD_ON_DATA_ACCESS;
  return table[id] ?? null;
}

/**
 * Add-ons whose data is about families' children, so the next step after turning one on is to ask
 * the families for their consent (the consent record the console keeps under Health, Consents).
 */
export const ADD_ON_ASKS_FAMILY_CONSENT: ReadonlySet<AddOnId> = new Set<AddOnId>([
  "wearables",
  "live_streaming",
]);
