import { communitySettings, type CommunitySettings } from "@academorix/domain";
import { Subscription } from "encore.dev/pubsub";
import { settings } from "~encore/clients";

import { consumerRegistry, createSettingsClient, type SettingsClient } from "#lib/settings-client";
import { settingsChanged } from "../../../../../../platform/settings/src/infra/topics";
import definitions, {
  EXTERNAL_TOKEN_KEY,
  QUICK_REACTIONS_KEY,
} from "../../community/functions/settings-definitions.function";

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

// The Buffer token is a secret: never read with the plain values (`external/registry.ts` reads it).
// The quick reactions are read on their own, only while their flag is on (quick-reactions.ts).
const KEYS = Object.keys(definitions).filter(
  (k) => k !== EXTERNAL_TOKEN_KEY && k !== QUICK_REACTIONS_KEY,
);

/** The academy's community settings, clamped and defaulted by the domain. */
export async function settingsFor(tenantId: string): Promise<CommunitySettings> {
  const c = await getClient();
  const raw: Record<string, unknown> = {};
  for (const key of KEYS) raw[key] = await c.value(tenantId, key);
  return communitySettings(raw);
}

/** The academy's stored quick reactions (`community.quickReactions`; the domain checks them). */
export async function quickReactionsSetting(tenantId: string): Promise<unknown> {
  return (await getClient()).value(tenantId, QUICK_REACTIONS_KEY);
}

/** Drop one academy's cached settings (tests; production drops them on `settings-changed`). */
export async function forgetSettings(tenantId: string): Promise<void> {
  (await getClient()).invalidate(tenantId);
}
