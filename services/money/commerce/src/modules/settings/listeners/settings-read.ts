import {
  BOOKING_POLICY_SETTINGS,
  DEFAULT_LOW_UNITS_AT,
  bookingPolicyFromSettings,
  type BookingPolicy,
} from "@academorix/domain";
import { APIError } from "encore.dev/api";
import { Subscription } from "encore.dev/pubsub";
import { settings } from "~encore/clients";

import {
  consumerRegistry,
  createSettingsClient,
  type SettingsClient,
} from "../../../../../../lib/settings-client";
import { settingsChanged } from "../../../../../../platform/settings/src/infra/topics";

/*
 * commerce's spec 049 Effective Values for the caller's academy: read with the request's own
 * AuthData, cached per tenant, dropped on `settings-changed`, Registry defaults while the
 * Settings Service is unreachable.
 */

let client: Promise<SettingsClient> | null = null;
const getClient = () =>
  (client ??= consumerRegistry().then((registry) =>
    createSettingsClient({
      registry,
      fetch: () => settings.effectiveInternal({ scope: "tenant" }),
    }),
  ));

export const _commerceSettingsCache = new Subscription(settingsChanged, "commerce-settings-cache", {
  handler: async (e) => {
    (await getClient()).invalidate(e.tenantId);
    dropTenantValues(e.tenantId);
  },
});

/*
 * The academy's tenant-scope values of every key the former `commerce_settings` row held, read
 * by tenant id (no caller: crons, subscribers, and `loadSettings(em)` inside a write). Fresh for
 * 30 s, dropped on `settings-changed` and after our own write; while the Settings Service is
 * unreachable the last set is served for up to 10 minutes, then the call fails (money is never
 * computed from guessed values).
 */
export const TENANT_PREFIXES = [
  "commerce.",
  "trial.",
  "currency.",
  "invoicing.",
  "refunds.",
  "pricing.",
  "memberships.",
  "payments.",
  "credits.",
  "billing.",
  "recommendations.",
  "reporting.",
] as const;
const VALUES_FRESH_MS = 30_000;
const VALUES_STALE_MS = 10 * 60_000;
const valueCache = new Map<string, { at: number; values: Map<string, unknown> }>();

export function dropTenantValues(tenantId: string | null): void {
  if (tenantId === null) valueCache.clear();
  else valueCache.delete(tenantId);
}

/** Key to Effective tenant value, for every key under `TENANT_PREFIXES`. */
export async function tenantValues(tenantId: string): Promise<Map<string, unknown>> {
  const hit = valueCache.get(tenantId);
  if (hit && Date.now() - hit.at < VALUES_FRESH_MS) return hit.values;
  try {
    const sets = await Promise.all(
      TENANT_PREFIXES.map((prefix) => settings.tenantValuesInternal({ tenantId, prefix })),
    );
    const values = new Map(sets.flatMap((s) => s.entries.map((e) => [e.key, e.value] as const)));
    valueCache.set(tenantId, { at: Date.now(), values });
    return values;
  } catch {
    if (hit && Date.now() - hit.at < VALUES_STALE_MS) return hit.values;
    throw APIError.unavailable("Invoicing and payment settings are unavailable; try again");
  }
}

/** The academy's booking-policy settings (spec 058 E.8) — the base a new policy version starts from. */
export async function bookingPolicySettings(tenantId: string): Promise<BookingPolicy> {
  const c = await getClient();
  const keys = Object.values(BOOKING_POLICY_SETTINGS);
  const values = new Map(
    await Promise.all(keys.map(async (k) => [k, await c.value(tenantId, k)] as const)),
  );
  return bookingPolicyFromSettings((k) => values.get(k as (typeof keys)[number]));
}

/**
 * `credits.lowBalanceAt` (spec 058 E.29) without a caller (consumers and crons run as the system):
 * notify the payer at this many usable units or fewer; 0 = never. Unreadable = the default.
 */
export async function lowUnitsAt(tenantId: string): Promise<number> {
  try {
    const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "credits." });
    const v = entries.find((e) => e.key === "credits.lowBalanceAt")?.value;
    return typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : DEFAULT_LOW_UNITS_AT;
  } catch {
    return DEFAULT_LOW_UNITS_AT;
  }
}

/** Default and range of `commerce.guestPayLinkDays` (also the Registry entry's bounds). */
export const DEFAULT_GUEST_PAY_LINK_DAYS = 14;

/**
 * `commerce.guestPayLinkDays`: how many days a guest pay link (an outside hirer with no account) stays valid. A policy
 * setting, never a constant; a value that is not a whole number from 1 to 90 reads as the default.
 */
export async function guestPayLinkDays(tenantId: string): Promise<number> {
  try {
    const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "commerce." });
    const v = entries.find((e) => e.key === "commerce.guestPayLinkDays")?.value;
    return typeof v === "number" && Number.isSafeInteger(v) && v >= 1 && v <= 90
      ? v
      : DEFAULT_GUEST_PAY_LINK_DAYS;
  } catch {
    return DEFAULT_GUEST_PAY_LINK_DAYS;
  }
}

/** Default of `commerce.guestContactRetentionDays`. */
export const DEFAULT_GUEST_CONTACT_RETENTION_DAYS = 90;

/**
 * `commerce.guestContactRetentionDays`: how many days a guest invoice's contact address (for the receipt) is kept
 * after it was written; a value that is not a whole number from 1 to 1095 reads as the default.
 */
export async function guestContactRetentionDays(tenantId: string): Promise<number> {
  try {
    const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "commerce." });
    const v = entries.find((e) => e.key === "commerce.guestContactRetentionDays")?.value;
    return typeof v === "number" && Number.isSafeInteger(v) && v >= 1 && v <= 1095
      ? v
      : DEFAULT_GUEST_CONTACT_RETENTION_DAYS;
  } catch {
    return DEFAULT_GUEST_CONTACT_RETENTION_DAYS;
  }
}

/** `pricing.sibling.payg` (spec 058 E.35): the sibling discount also prices pay-as-you-go sessions. */
export async function siblingOnPayg(tenantId: string): Promise<boolean> {
  return (await (await getClient()).value(tenantId, "pricing.sibling.payg")) === true;
}

/**
 * `payments.autopay.allowed` (spec 057 V.25): true = the academy offers automatic card payments.
 * The registry default is OFF; only an explicit true (the academy's own value or an operator's
 * platform value) turns it on.
 */
export async function autopayAllowed(tenantId: string): Promise<boolean> {
  // Read straight from the Settings Service (not the per-process cache): the switch is a money
  // decision, and a stale cached "off" after the academy turned it on (or "on" after off) is wrong.
  return autopayAllowedFor(tenantId);
}

/** The same value without a caller (the dunning cron); unreadable = off (never charge on a guess). */
export async function autopayAllowedFor(tenantId: string): Promise<boolean> {
  try {
    const { entries } = await settings.tenantValuesInternal({
      tenantId,
      prefix: "payments.",
    });
    return entries.find((e) => e.key === "payments.autopay.allowed")?.value === true;
  } catch {
    return false;
  }
}

/**
 * `invoicing.family.consolidate` (spec 058 E.34) without a caller (the billing cron): one invoice
 * per payer and branch for children renewing together. Unreadable = the default (off).
 */
export async function familyInvoicesOn(tenantId: string): Promise<boolean> {
  try {
    const { entries } = await settings.tenantValuesInternal({
      tenantId,
      prefix: "invoicing.",
    });
    return entries.find((e) => e.key === "invoicing.family.consolidate")?.value === true;
  } catch {
    return false;
  }
}
