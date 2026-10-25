import {
  BOOKING_POLICY_SETTINGS,
  bookingPolicyFromSettings,
  revenueRecognitionOf,
  type BookingPolicy,
  type RevenueRecognition,
} from "@academorix/domain";
import { Subscription } from "encore.dev/pubsub";
import { settings } from "~encore/clients";

import {
  consumerRegistry,
  createSettingsClient,
  type SettingsClient,
} from "../../lib/settings-client";
import { settingsChanged } from "../../platform/settings/events";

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
  handler: async (e) => (await getClient()).invalidate(e.tenantId),
});

/** The academy's booking-policy settings (spec 058 E.8) — the base a new policy version starts from. */
export async function bookingPolicySettings(tenantId: string): Promise<BookingPolicy> {
  const c = await getClient();
  const keys = Object.values(BOOKING_POLICY_SETTINGS);
  const values = new Map(
    await Promise.all(keys.map(async (k) => [k, await c.value(tenantId, k)] as const)),
  );
  return bookingPolicyFromSettings((k) => values.get(k as (typeof keys)[number]));
}

/** `pricing.sibling.payg` (spec 058 E.35): the sibling discount also prices pay-as-you-go sessions. */
export async function siblingOnPayg(tenantId: string): Promise<boolean> {
  return (await (await getClient()).value(tenantId, "pricing.sibling.payg")) === true;
}

/** `payments.autopay.allowed` (spec 057 V.25): false = the academy takes no automatic card payments. */
export async function autopayAllowed(tenantId: string): Promise<boolean> {
  return (await (await getClient()).value(tenantId, "payments.autopay.allowed")) !== false;
}

/** The same value without a caller (the dunning cron); unreadable = the default (allowed). */
export async function autopayAllowedFor(tenantId: string): Promise<boolean> {
  try {
    const { entries } = await settings.tenantValuesInternal({
      tenantId,
      prefix: "payments.",
    });
    return entries.find((e) => e.key === "payments.autopay.allowed")?.value !== false;
  } catch {
    return true;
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

/**
 * `revenue.recognition` (spec 058 §6) without a caller (webhooks, the billing cron): session lots
 * defer their value on `consumption` (the default), or stay in revenue at issue on `invoice`.
 * Unreadable = the default.
 */
export async function revenueRecognitionFor(tenantId: string): Promise<RevenueRecognition> {
  try {
    const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "revenue." });
    return revenueRecognitionOf(entries.find((e) => e.key === "revenue.recognition")?.value);
  } catch {
    return "consumption";
  }
}
