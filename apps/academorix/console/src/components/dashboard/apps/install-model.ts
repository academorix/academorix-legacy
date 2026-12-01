/*
 * The pure half of the install drawer (ACA-2606, board AppsStore F4): what the address names, which
 * step shows, the one primary action, and the money the drawer prints, all derived only from the
 * server's quote. Nothing here decides a price, a plan, an academy or a permission: the quote does
 * (`canManage`, `decision`, the price book's amounts); this only reads it. No React, so a node test
 * imports it.
 */
import {
  addOnOfStoreAppId,
  STORE_APP_ID_PATTERN,
  storeConnectionTarget,
  type AcademyPlanId,
  type AddOnId,
  type Money,
} from "@academorix/domain";

/**
 * What `/apps/<appId>` names: an add-on's drawer, a connection's connector page, a console page of
 * its own (UAE PASS, linked on the member's security page), or nothing known.
 */
export type AppRoute =
  | { kind: "addOn"; addOn: AddOnId }
  | { kind: "connector"; id: string }
  | { kind: "page"; path: string }
  | { kind: "unknown" };

/**
 * The store's app id from the address. An add-on opens the install drawer; a connection the store
 * lists opens its own connector page, where connecting lives, under the console's own id for it
 * (`storeConnectionTarget`: Google Calendar is `calendar`, Zapier and Webhooks and API are
 * `webhooks` …), or the console page that sets it up (UAE PASS); anything else is "not in the
 * store". The id is the only thing read from the address; a page's path is the domain's table's.
 * Every app page of the store hands off here, free connections included (ACA-2605 r5).
 */
export function appRoute(appId: string | undefined, connectorIds: readonly string[]): AppRoute {
  const addOn = addOnOfStoreAppId(appId);
  if (addOn) return { kind: "addOn", addOn };
  if (appId && appId.length <= 48 && STORE_APP_ID_PATTERN.test(appId)) {
    const target = storeConnectionTarget(appId);
    if (target.kind === "page") return { kind: "page", path: target.path };
    const id = connectorIds.find((c) => c === target.id);
    if (id) return { kind: "connector", id };
  }
  return { kind: "unknown" };
}

/** The drawer's three steps, in order (Academy, Access, On). */
export const INSTALL_STEPS = ["academy", "access", "on"] as const;
export type InstallStep = (typeof INSTALL_STEPS)[number];

export type StepStatus = "not-started" | "in-progress" | "completed";

/** Each step's status: the ones before the current step are done, the current one in progress. */
export function stepStatuses(current: InstallStep): StepStatus[] {
  const at = INSTALL_STEPS.indexOf(current);
  return INSTALL_STEPS.map((_, i) =>
    i < at || current === "on" ? "completed" : i === at ? "in-progress" : "not-started",
  );
}

/**
 * The step the drawer shows for the step the address asks for (`?step=`, so a reload or a shared
 * link lands where it was). A refused app shows only its first step (the notice says why; Access
 * and the price are never reached); the last step shows only after this drawer added or asked for
 * the app, so an address can't jump to "is on"; once it did, the last step stays.
 */
export function shownStep(
  asked: InstallStep,
  decision: QuoteFacts["decision"],
  finished: boolean,
): InstallStep {
  if (finished) return "on";
  if (decision === "refused") return "academy";
  return asked === "on" ? "access" : asked;
}

/** The part of the quote the drawer's choices read. */
export interface QuoteFacts {
  decision: "install" | "request" | "refused";
  canManage: boolean;
  pendingRequest: { id: string; createdAt: string } | null;
}

/** The foot's one primary on a step: Continue, Add, Send request, or none. */
export type PrimaryAction = "continue" | "install" | "request" | "none";

export function primaryAction(q: QuoteFacts, step: InstallStep): PrimaryAction {
  if (step === "on" || q.decision === "refused") return "none";
  if (step === "academy") return "continue";
  if (q.decision === "install" && q.canManage) return "install";
  if (q.decision === "request" && q.pendingRequest === null) return "request";
  return "none";
}

/** The part of the quote's offer the drawer prints. */
export interface OfferFacts {
  kind: "price" | "included" | "unpriced" | "not_sold";
  currency: string | null;
  amountMinor: number | null;
  perUnitMinor: number | null;
  includedUnits: number | null;
  billing: string | null;
  setupMinor: number | null;
}

/** How the flat price recurs, as the price line says it. */
export type PricePeriod = "month" | "year" | "once" | "use";

export interface PriceParts {
  /** The flat price, when there is one (never for an add-on billed only by use). */
  amount: Money | null;
  period: PricePeriod;
  /** The price of each unit past `includedUnits`. */
  unit: Money | null;
  includedUnits: number | null;
  setup: Money | null;
  /** The first partial month the server computed. */
  firstPartial: Money | null;
}

const PERIOD: Readonly<Record<string, PricePeriod>> = {
  plan_interval: "month",
  year: "year",
  one_off: "once",
  per_unit_month: "use",
  per_event: "use",
};

const money = (amountMinor: number | null, currency: string): Money | null =>
  amountMinor !== null && Number.isSafeInteger(amountMinor) && amountMinor > 0
    ? { amountMinor, currency }
    : null;

/**
 * The money of a price offer, exactly as the server sent it (integer minor units, its currency), or
 * null when the offer is not a price: a Coming, included, unsold or unpriced app shows no price.
 */
export function priceParts(offer: OfferFacts, firstPartialMinor: number | null): PriceParts | null {
  if (offer.kind !== "price" || offer.currency === null) return null;
  const amount = money(offer.amountMinor, offer.currency);
  const unit = money(offer.perUnitMinor, offer.currency);
  if (!amount && !unit) return null;
  return {
    amount,
    period: amount ? (PERIOD[offer.billing ?? ""] ?? "month") : "use",
    unit,
    includedUnits: offer.includedUnits,
    setup: money(offer.setupMinor, offer.currency),
    firstPartial: money(firstPartialMinor, offer.currency),
  };
}

/** The roles the "You are …" line can name, most senior first (presentation only). */
export const ROLE_ORDER = [
  "owner",
  "admin",
  "branch_manager",
  "finance",
  "head_coach",
  "coach",
  "front_desk",
  "medical",
  "dsl",
  "viewer",
  "guardian",
  "athlete",
] as const;
export type ShownRole = (typeof ROLE_ORDER)[number];

/** The most senior role of the caller's, for the line under the academy; null when none is known. */
export function shownRole(roles: readonly string[]): ShownRole | null {
  return ROLE_ORDER.find((r) => roles.includes(r)) ?? null;
}

/** The plans that include it, in the price book's order, at most three named. */
export function includedPlans(plans: readonly AcademyPlanId[]): AcademyPlanId[] {
  return plans.slice(0, 3);
}
