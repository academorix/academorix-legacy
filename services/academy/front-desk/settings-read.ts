import { TILL_REVIEW_THRESHOLD_MINOR } from "@academorix/domain";
import { Subscription } from "encore.dev/pubsub";
import { settings } from "~encore/clients";

import {
  consumerRegistry,
  createSettingsClient,
  type SettingsClient,
} from "../../lib/settings-client";
import { settingsChanged } from "../../platform/settings/events";

/*
 * `frontDesk.*` Effective Values for the caller's academy (spec 049 Req 11): read with the
 * request's own AuthData, cached per tenant, dropped on `settings-changed`, Registry defaults
 * while the Settings Service is unreachable.
 */

let client: Promise<SettingsClient> | null = null;
const getClient = () =>
  (client ??= consumerRegistry().then((registry) =>
    createSettingsClient({
      registry,
      fetch: () => settings.effectiveInternal({ scope: "tenant" }),
    }),
  ));

export const _frontDeskSettingsCache = new Subscription(
  settingsChanged,
  "frontdesk-settings-cache",
  { handler: async (e) => (await getClient()).invalidate(e.tenantId) },
);

/** A stored value that isn't a whole, non-negative amount falls back to the default. */
export const reviewThresholdOf = (v: unknown): number =>
  Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : TILL_REVIEW_THRESHOLD_MINOR;

/** Absolute till variance (minor units) above which a close waits for a second person. */
export async function tillReviewThreshold(tenantId: string): Promise<number> {
  const v = await (await getClient()).value(tenantId, "frontDesk.till.varianceReviewMinor");
  return reviewThresholdOf(v);
}
