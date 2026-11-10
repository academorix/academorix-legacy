import { defineEvents } from "@academorix/analytics";
import { describe, expect, it } from "vitest";

import { ACADEMORIX_EVENTS, MARKETING_CHANNEL_SETS, marketingChannelSet } from "./catalog";

describe("the Academorix event catalog", () => {
  it("passes the catalog check (no PII-shaped keys, declared prop kinds only)", () => {
    expect(() => defineEvents(ACADEMORIX_EVENTS)).not.toThrow();
  });

  it("declares the events the shared components send", () => {
    for (const name of ["click", "impression", "page_view", "screen_view"])
      expect(Object.keys(ACADEMORIX_EVENTS)).toContain(name);
  });

  it("a marketing channel list is one closed enum value, in canonical order", () => {
    expect(marketingChannelSet(["sms", "email"])).toBe("email,sms");
    expect(marketingChannelSet(["in_app", "push", "email", "sms"])).toBe("email,push,in_app,sms");
    expect(marketingChannelSet([])).toBeNull();
    expect(marketingChannelSet(["whatsapp"])).toBeNull();
    expect(new Set(MARKETING_CHANNEL_SETS).size).toBe(15);
  });
});
