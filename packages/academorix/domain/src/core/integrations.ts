import type { ProviderStatus, SmsProviderId } from "./comms/marketing";
import type { ConnectionStatus } from "./coaching/wearables";

/*
 * Integrations directory (backlog 12.8): which third-party apps an academy can connect, what each
 * one unlocks, and the state each is in, derived from the owning service's own status answer.
 * Pure; the console renders the directory and features ask `isCapabilityUnlocked` (e.g. a
 * verified Unifonic or Twilio account unlocks SMS as a delivery channel).
 */

export type IntegrationId =
  | "stripe"
  | "unifonic"
  | "twilio"
  | "calendar"
  | "footbar"
  | "whatsapp"
  | "resend"
  | "webhooks"
  | "accounting"
  | "xbotgo";

export type IntegrationCapability =
  | "card_payments"
  | "payouts"
  | "sms_channel"
  | "calendar_sync"
  | "wearable_data"
  | "whatsapp_channel"
  | "email_delivery"
  | "webhook_delivery"
  | "accounting_sync";

/** `attention`: started but not usable yet (onboarding, unverified, paused, needs reconnect). */
export type IntegrationState = "connected" | "attention" | "available";

export interface IntegrationDefinition {
  id: IntegrationId;
  category: "payments" | "messaging" | "scheduling" | "performance" | "developer" | "finance";
  unlocks: readonly IntegrationCapability[];
  /** Console route where it is installed and configured (absent while `soon`). */
  configurePath?: string;
  /** Listed so the academy sees the roadmap; nothing to connect yet, so it never unlocks. */
  soon?: boolean;
}

export const INTEGRATIONS: readonly IntegrationDefinition[] = [
  {
    id: "stripe",
    category: "payments",
    unlocks: ["card_payments", "payouts"],
    configurePath: "/settings/payments",
  },
  {
    id: "unifonic",
    category: "messaging",
    unlocks: ["sms_channel"],
    configurePath: "/marketing/settings",
  },
  {
    id: "twilio",
    category: "messaging",
    unlocks: ["sms_channel"],
    configurePath: "/marketing/settings",
  },
  {
    id: "calendar",
    category: "scheduling",
    unlocks: ["calendar_sync"],
    configurePath: "/settings/calendar",
  },
  {
    id: "footbar",
    category: "performance",
    unlocks: ["wearable_data"],
    configurePath: "/settings/integrations/footbar",
  },
  {
    id: "whatsapp",
    category: "messaging",
    unlocks: ["whatsapp_channel"],
    soon: true,
  },
  {
    id: "resend",
    category: "messaging",
    unlocks: ["email_delivery"],
    soon: true,
  },
  {
    id: "webhooks",
    category: "developer",
    unlocks: ["webhook_delivery"],
    configurePath: "/settings/integrations/webhooks",
  },
  {
    id: "accounting",
    category: "finance",
    unlocks: ["accounting_sync"],
    soon: true,
  },
  /*
   * XbotGo AI sports camera (ACA-2628): listed honestly as in development. Nothing connects yet and
   * it unlocks nothing until the video module ships, after XbotGo answers on its API and terms.
   */
  {
    id: "xbotgo",
    category: "performance",
    unlocks: [],
    soon: true,
  },
];

export const integrationById = (id: string | undefined): IntegrationDefinition | undefined =>
  INTEGRATIONS.find((i) => i.id === id);

export type IntegrationStates = Partial<Record<IntegrationId, IntegrationState>>;

/** Stripe Connect: `active` is connected; onboarding / restricted still need the owner. */
export function stripeIntegrationState(s: {
  state: "not_started" | "onboarding" | "restricted" | "active";
}): IntegrationState {
  if (s.state === "active") return "connected";
  return s.state === "not_started" ? "available" : "attention";
}

/** The academy picks one SMS provider; only that one can be connected. */
export function smsIntegrationStates(v: {
  provider: SmsProviderId | null;
  status: ProviderStatus;
}): Record<SmsProviderId, IntegrationState> {
  const picked: IntegrationState =
    v.status === "verified" ? "connected" : v.status === "unconfigured" ? "available" : "attention";
  return {
    unifonic: v.provider === "unifonic" ? picked : "available",
    twilio: v.provider === "twilio" ? picked : "available",
  };
}

export function calendarIntegrationState(s: { links: readonly unknown[] }): IntegrationState {
  return s.links.length > 0 ? "connected" : "available";
}

/** Webhooks: connected while at least one endpoint is on; all paused needs attention. */
export function webhooksIntegrationState(o: {
  items: readonly { enabled: boolean }[];
}): IntegrationState {
  if (o.items.length === 0) return "available";
  return o.items.some((e) => e.enabled) ? "connected" : "attention";
}

/** Footbar connects per athlete: one live connection is enough to unlock the data. */
export function footbarIntegrationState(o: {
  connections: readonly { status: ConnectionStatus }[];
}): IntegrationState {
  if (o.connections.some((c) => c.status === "connected")) return "connected";
  return o.connections.some((c) => c.status === "needs_reconnect") ? "attention" : "available";
}

/** Capabilities unlocked by the connected integrations, in catalogue order, without repeats. */
export function unlockedCapabilities(states: IntegrationStates): IntegrationCapability[] {
  const out = new Set<IntegrationCapability>();
  for (const i of INTEGRATIONS)
    if (!i.soon && states[i.id] === "connected") i.unlocks.forEach((c) => out.add(c));
  return [...out];
}

export const isCapabilityUnlocked = (states: IntegrationStates, c: IntegrationCapability) =>
  unlockedCapabilities(states).includes(c);
