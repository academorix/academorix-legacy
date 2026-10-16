import { Subscription } from "encore.dev/pubsub";

import { settingsChanged } from "../settings/events";
import { defaultsStore } from "./settings";

/*
 * Drop an academy's cached notification defaults when the Settings Service says one of its
 * values changed (spec 049 Requirement 11). A `null` tenant is a platform value: drop them all.
 */
export const _notificationsSettingsCache = new Subscription(
  settingsChanged,
  "notifications-settings-cache",
  { handler: async (e) => defaultsStore.invalidate(e.tenantId) },
);
