import { Subscription } from "encore.dev/pubsub";
import { settings } from "~encore/clients";

import {
  consumerRegistry,
  createSettingsClient,
  type SettingsClient,
} from "../../lib/settings-client";
import { settingsChanged } from "../settings/events";

/*
 * The `support.*` Effective Values (./settings.ts) for the caller's academy, read from the
 * Settings Service with the request's own AuthData (spec 049 Req 11): cached per tenant, dropped
 * on `settings-changed`, Registry defaults while the Settings Service is unreachable.
 */

export interface SupportSettings {
  chatEnabled: boolean;
  chatMobile: boolean;
  intercomAppId: string;
  intercomRegion: "us" | "eu" | "au";
  helpCentreUrl: string;
  mailbox: string;
}

let client: Promise<SettingsClient> | null = null;
const getClient = () =>
  (client ??= consumerRegistry().then((registry) =>
    createSettingsClient({
      registry,
      fetch: () => settings.effectiveInternal({ scope: "tenant" }),
    }),
  ));

export const _supportSettingsCache = new Subscription(settingsChanged, "support-settings-cache", {
  handler: async (e) => (await getClient()).invalidate(e.tenantId),
});

export async function supportSettings(tenantId: string | null): Promise<SupportSettings> {
  const c = await getClient();
  const v = (k: string) => c.value(tenantId, k);
  const region = String(await v("support.intercom.region"));
  return {
    chatEnabled: (await v("support.chat.enabled")) === true,
    chatMobile: (await v("support.chat.mobile")) === true,
    intercomAppId: String((await v("support.intercom.appId")) ?? ""),
    intercomRegion: region === "us" || region === "au" ? region : "eu",
    helpCentreUrl: String(await v("support.helpCentre.url")),
    mailbox: String(await v("support.mailbox")),
  };
}
