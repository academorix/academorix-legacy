import type { ProviderStatus, SmsProviderId } from "./marketing";
import type { ConnectionStatus } from "./wearables";

/*
 * Integrations directory (backlog 12.8): which third-party apps an academy can connect, what each
 * one unlocks, and the state each is in, derived from the owning service's own status answer.
 * Pure; the console renders the directory and features ask `isCapabilityUnlocked` (e.g. a
 * verified Unifonic or Twilio account unlocks SMS as a delivery channel).
 */

export type IntegrationId = "stripe" | "unifonic" | "twilio" | "calendar" | "footbar";

export type IntegrationCapability =
  | "card_payments"
  | "payouts"
  | "sms_channel"
  | "calendar_sync"
  | "wearable_data";

/** `attention`: started but not usable yet (onboarding, unverified, paused, needs reconnect). */
export type IntegrationState = "connected" | "attention" | "available";

export interface IntegrationDefinition {
  id: IntegrationId;
  category: "payments" | "messaging" | "scheduling" | "performance";
  unlocks: readonly IntegrationCapability[];
  /** Console route where it is installed and configured. */
  configurePath: string;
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
];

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
    if (states[i.id] === "connected") i.unlocks.forEach((c) => out.add(c));
  return [...out];
}

export const isCapabilityUnlocked = (states: IntegrationStates, c: IntegrationCapability) =>
  unlockedCapabilities(states).includes(c);
