import { describe, expect, it } from "vitest";

import { routeChannels } from "../channel-router";
import type { DeliveryPlan } from "../notifications";

const plan = (skip: string[]): DeliveryPlan => ({
  mandatory: false,
  urgent: false,
  decisions: (["in_app", "push", "email", "sms", "whatsapp"] as const).map((channel) => ({
    channel,
    action: skip.includes(channel) ? "skip" : "send",
    reason: skip.includes(channel) ? "no_consent" : "enabled",
  })),
});

describe("routeChannels", () => {
  it("picks the first eligible channel and orders the rest as fallbacks", () => {
    const r = routeChannels(plan(["push"]), "transactional");
    expect(r.chosen).toBe("whatsapp");
    expect(r.fallbacks).toEqual(["sms", "email"]);
    expect(r.considered[0]).toEqual({ channel: "push", eligible: false, reason: "no_consent" });
  });
  it("OTP only uses WhatsApp and SMS", () => {
    expect(routeChannels(plan(["whatsapp"]), "otp")).toMatchObject({
      chosen: "sms",
      fallbacks: [],
    });
    expect(routeChannels(plan(["whatsapp", "sms"]), "otp").chosen).toBeNull();
  });
  it("marketing without consent on any channel routes nowhere", () => {
    expect(
      routeChannels(plan(["push", "email", "sms", "whatsapp"]), "marketing").chosen,
    ).toBeNull();
  });
  it("KSA puts SMS ahead of WhatsApp", () => {
    expect(routeChannels(plan(["push"]), "transactional", "sa").chosen).toBe("sms");
  });
});
