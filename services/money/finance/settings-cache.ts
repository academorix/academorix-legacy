import { Subscription } from "encore.dev/pubsub";

import { settingsChanged } from "../../platform/settings/events";
import { settingsStore } from "./present";

/*
 * Drop an academy's cached finance settings when the Settings Service says one of its values
 * changed (spec 049 Requirement 11). A `null` tenant is a platform value: drop them all.
 */
export const _financeSettingsCache = new Subscription(settingsChanged, "finance-settings-cache", {
  handler: async (e) => settingsStore.invalidate(e.tenantId),
});
