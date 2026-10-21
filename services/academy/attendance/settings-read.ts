import { Subscription } from "encore.dev/pubsub";
import { settings } from "~encore/clients";

import {
  consumerRegistry,
  createSettingsClient,
  type SettingsClient,
} from "../../lib/settings-client";
import { settingsChanged } from "../../platform/settings/events";
import { alertThreshold } from "./absence-streak";

/*
 * `attendance.*` Effective Values for the caller's academy (spec 049 Req 11): read with the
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

export const _attendanceSettingsCache = new Subscription(
  settingsChanged,
  "attendance-settings-cache",
  { handler: async (e) => (await getClient()).invalidate(e.tenantId) },
);

/** Unexcused absences in a row before an alert (2–10, default 2). */
export async function absenceAlertAfter(tenantId: string): Promise<number> {
  const v = await (await getClient()).value(tenantId, "attendance.absenceAlertAfter");
  return alertThreshold(v);
}
