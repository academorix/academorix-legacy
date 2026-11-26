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

export type SupportChatProvider = "none" | "intercom" | "chatwoot";

export interface SupportSettings {
  /** Which chat the apps load (`support.chat.provider`); "none" until an operator picks one. */
  chatProvider: SupportChatProvider;
  chatEnabled: boolean;
  chatMobile: boolean;
  intercomAppId: string;
  intercomRegion: "us" | "eu" | "au";
  /** The self-hosted Chatwoot origin, no trailing slash; "" = not configured. */
  chatwootBaseUrl: string;
  /** The Chatwoot website inbox's public token; "" = not configured. */
  chatwootWebsiteToken: string;
  /** The Help Centre address; "" = not set (the default, ACA-2124): no Help Centre links. */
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
  const provider = String(await v("support.chat.provider"));
  return {
    chatProvider: provider === "intercom" || provider === "chatwoot" ? provider : "none",
    chatEnabled: (await v("support.chat.enabled")) === true,
    chatMobile: (await v("support.chat.mobile")) === true,
    intercomAppId: String((await v("support.intercom.appId")) ?? ""),
    intercomRegion: region === "us" || region === "au" ? region : "eu",
    chatwootBaseUrl: String((await v("support.chatwoot.baseUrl")) ?? "").replace(/\/+$/, ""),
    chatwootWebsiteToken: String((await v("support.chatwoot.websiteToken")) ?? ""),
    helpCentreUrl: String((await v("support.helpCentre.url")) ?? ""),
    mailbox: String(await v("support.mailbox")),
  };
}
