import {
  BOOKING_POLICY_SETTINGS,
  bookingPolicyFromSettings,
  type BookingPolicy,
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
