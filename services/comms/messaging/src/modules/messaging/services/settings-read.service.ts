// Academorix file contract:
// Purpose: Reads messaging.* effective values per academy through a cached settings client, dropped on settings-changed, with registry defaults when settings is unreachable.
// Boundary: what settings-read.service declares and nothing the rest of the messaging module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { editWindow } from "@academorix/domain";
import { Subscription } from "encore.dev/pubsub";
import { settings } from "~encore/clients";

import {
  consumerRegistry,
  createSettingsClient,
  type SettingsClient,
} from "../../../../../../lib/settings-client";
import { settingsChanged } from "../../../../../../platform/settings/events";

/*
 * `messaging.*` Effective Values for the caller's academy (spec 049 Req 11): read with the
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

export const _messagingSettingsCache = new Subscription(
  settingsChanged,
  "messaging-settings-cache",
  { handler: async (e) => (await getClient()).invalidate(e.tenantId) },
);

/** Whether a message notification carries a body preview and the subject (default on). */
export async function pushPreviews(tenantId: string): Promise<boolean> {
  return (await (await getClient()).value(tenantId, "messaging.pushPreviews")) !== false;
}

/** Whether links in messages get a server-fetched preview (default off; off when unreadable). */
export async function linkPreviews(tenantId: string): Promise<boolean> {
  return (await (await getClient()).value(tenantId, "messaging.linkPreviews")) === true;
}

/** Minutes after sending that the sender may edit (0 = off, default 15). */
export async function editWindowMinutes(tenantId: string): Promise<number> {
  return editWindow(await (await getClient()).value(tenantId, "messaging.editWindowMinutes"));
}
