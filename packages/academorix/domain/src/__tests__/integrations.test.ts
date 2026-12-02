import { describe, expect, it } from "vitest";

import {
  calendarIntegrationState,
  footbarIntegrationState,
  isCapabilityUnlocked,
  smsIntegrationStates,
  stripeIntegrationState,
  unlockedCapabilities,
  webhooksIntegrationState,
  INTEGRATIONS,
} from "../core/integrations";

describe("integration states", () => {
  it("maps Stripe Connect", () => {
    expect(stripeIntegrationState({ state: "active" })).toBe("connected");
    expect(stripeIntegrationState({ state: "restricted" })).toBe("attention");
    expect(stripeIntegrationState({ state: "not_started" })).toBe("available");
  });

  it("connects only the picked SMS provider once verified", () => {
    expect(smsIntegrationStates({ provider: "unifonic", status: "verified" })).toEqual({
      unifonic: "connected",
      twilio: "available",
    });
    expect(smsIntegrationStates({ provider: "twilio", status: "paused" }).twilio).toBe("attention");
    expect(smsIntegrationStates({ provider: null, status: "unconfigured" }).unifonic).toBe(
      "available",
    );
  });

  it("maps calendar links and Footbar connections", () => {
    expect(calendarIntegrationState({ links: [] })).toBe("available");
    expect(calendarIntegrationState({ links: [{}] })).toBe("connected");
    expect(footbarIntegrationState({ connections: [{ status: "needs_reconnect" }] })).toBe(
      "attention",
    );
    expect(
      footbarIntegrationState({
        connections: [{ status: "revoked" }, { status: "connected" }],
      }),
    ).toBe("connected");
  });
});

describe("capability unlock", () => {
  it("unlocks SMS from a verified Unifonic account", () => {
    const states = smsIntegrationStates({ provider: "unifonic", status: "verified" });
    expect(isCapabilityUnlocked(states, "sms_channel")).toBe(true);
    expect(isCapabilityUnlocked(states, "card_payments")).toBe(false);
  });

  it("does not unlock from an integration that needs attention", () => {
    expect(unlockedCapabilities({ stripe: "attention", unifonic: "attention" })).toEqual([]);
  });

  it("dedupes and keeps catalogue order", () => {
    expect(
      unlockedCapabilities({ footbar: "connected", twilio: "connected", stripe: "connected" }),
    ).toEqual(["card_payments", "payouts", "sms_channel", "wearable_data"]);
  });
});

describe("directory catalogue", () => {
  it("lists every connector id once; soon ones have no config page and never unlock", () => {
    expect(new Set(INTEGRATIONS.map((i) => i.id)).size).toBe(INTEGRATIONS.length);
    for (const id of ["whatsapp", "resend", "accounting", "xbotgo"] as const) {
      const i = INTEGRATIONS.find((x) => x.id === id);
      expect(i?.soon).toBe(true);
      expect(i?.configurePath).toBeUndefined();
      expect(unlockedCapabilities({ [id]: "connected" })).toEqual([]);
    }
  });

  it("maps webhook endpoints and unlocks delivery while one is on", () => {
    expect(webhooksIntegrationState({ items: [] })).toBe("available");
    expect(webhooksIntegrationState({ items: [{ enabled: false }] })).toBe("attention");
    const connected = webhooksIntegrationState({ items: [{ enabled: true }] });
    expect(isCapabilityUnlocked({ webhooks: connected }, "webhook_delivery")).toBe(true);
  });
});
