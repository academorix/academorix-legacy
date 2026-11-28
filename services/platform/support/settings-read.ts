import { Subscription } from "encore.dev/pubsub";
import { settings } from "~encore/clients";

import { reasonRule, type ReasonRule } from "../../lib/operator-authority";
import {
  consumerRegistry,
  createSettingsClient,
  type SettingsClient,
} from "../../lib/settings-client";
import { settingsChanged } from "../settings/events";
import { validReason } from "./policy";
import { STEP_UP_ACTIONS_KEY, stepUpAsksFrom, type StepUpOptionalAction } from "./step-up-actions";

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

// The platform-scope set, for the operator reason rule below (one cached set: no tenant).
let platformClient: Promise<SettingsClient> | null = null;
const getPlatformClient = () =>
  (platformClient ??= consumerRegistry().then((registry) =>
    createSettingsClient({
      registry,
      fetch: () => settings.effectiveInternal({ scope: "platform" }),
    }),
  ));

export const _supportSettingsCache = new Subscription(settingsChanged, "support-settings-cache", {
  handler: async (e) => {
    (await getClient()).invalidate(e.tenantId);
    // A platform value changed (the reason rule among them): drop the platform set too.
    if (e.tenantId === null) (await getPlatformClient()).invalidate(null);
  },
});

/**
 * The operator's typed reason rule: the platform settings `ops.reason.minLength` /
 * `.maxLength` (CN-33a, ACA-1107), the same rule the Settings write path and the website's
 * operator endpoints apply. Cached for a minute and dropped on `settings-changed`, so a write
 * costs no extra cross-service call while the set is fresh. Fails safe: an unreadable answer is
 * the last set (up to 10 minutes) or the Registry default, and `reasonRule` re-applies the bounds
 * (an out-of-bounds or missing value is 10 / 500), so the check always runs and the shortest
 * allowed reason never falls below 10.
 */
export async function operatorReasonRule(): Promise<ReasonRule> {
  try {
    const c = await getPlatformClient();
    return reasonRule(
      await c.value(null, "ops.reason.minLength"),
      await c.value(null, "ops.reason.maxLength"),
    );
  } catch {
    return reasonRule();
  }
}

/**
 * An operator write's reason, trimmed, or `invalid_argument`
 * (`support_reason_must_be_characters`) outside the live rule (`operatorReasonRule`).
 */
export async function operatorReason(reason: string | undefined): Promise<string> {
  return validReason(reason, await operatorReasonRule());
}

/**
 * Whether the operator step-up policy makes this lower-stakes write ask for a fresh second factor
 * (`support.operator.stepUpActions`, R1-108c, ACA-1051). The same cached platform set as the
 * reason rule: a minute at a time, dropped on `settings-changed`. While the Settings Service
 * can't answer, the Registry default applies (no extra step-up: today's rule, never less); a
 * stored value that is not a list makes every optional write ask (`stepUpAsksFrom`).
 */
export async function operatorStepUpAsks(action: StepUpOptionalAction): Promise<boolean> {
  let stored: unknown = [];
  try {
    stored = await (await getPlatformClient()).value(null, STEP_UP_ACTIONS_KEY);
  } catch {
    stored = [];
  }
  return stepUpAsksFrom(stored).has(action);
}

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
