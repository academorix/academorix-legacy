import { communitySettings, type CommunitySettings } from "@academorix/domain";
import { Subscription } from "encore.dev/pubsub";
import { settings } from "~encore/clients";

import {
  consumerRegistry,
  createSettingsClient,
  type SettingsClient,
} from "../../lib/settings-client";
import { settingsChanged } from "../../platform/settings/events";
import definitions from "./settings-definitions";

/*
 * `community.*` Effective Values for the caller's academy (spec 049 Req 11): read with the
 * request's own AuthData, cached per tenant, dropped on `settings-changed`, Registry defaults
 * (the safe ones) while the Settings Service is unreachable.
 */

let client: Promise<SettingsClient> | null = null;
const getClient = () =>
  (client ??= consumerRegistry().then((registry) =>
    createSettingsClient({
      registry,
      fetch: () => settings.effectiveInternal({ scope: "tenant" }),
    }),
  ));

export const _communitySettingsCache = new Subscription(
  settingsChanged,
  "community-settings-cache",
  { handler: async (e) => (await getClient()).invalidate(e.tenantId) },
);

const KEYS = Object.keys(definitions);

/** The academy's community settings, clamped and defaulted by the domain. */
export async function settingsFor(tenantId: string): Promise<CommunitySettings> {
  const c = await getClient();
  const raw: Record<string, unknown> = {};
  for (const key of KEYS) raw[key] = await c.value(tenantId, key);
  return communitySettings(raw);
}

/** Drop one academy's cached settings (tests; production drops them on `settings-changed`). */
export async function forgetSettings(tenantId: string): Promise<void> {
  (await getClient()).invalidate(tenantId);
}
