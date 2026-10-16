import { Subscription } from "encore.dev/pubsub";

import { settingsChanged } from "../../platform/settings/events";
import { settingsStore } from "./settings";

/*
 * Drop an academy's cached development settings when the Settings Service says one of its values
 * changed (spec 049 Requirement 11). A `null` tenant is a platform value: drop them all.
 */
export const _developmentSettingsCache = new Subscription(
  settingsChanged,
  "development-settings-cache",
  {
    handler: async (e) => settingsStore.invalidate(e.tenantId),
  },
);
