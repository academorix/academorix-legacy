import { describe, expect, it } from "vitest";

import {
  nextMonthStart,
  usageCountersOf,
  type AiCreditsSource,
  type MessagingSource,
} from "../modules/support/actions/operator-academy-usage";

/* ACA-2634: the Ops academy page's AI credit and text message tiles, shaped without a database. */

const now = new Date("2026-11-30T09:41:00.000Z");
const ai: AiCreditsSource = {
  tokenPriced: true,
  used: 1_860,
  allowance: 2_000,
  remaining: 140,
  resetsAt: "2026-12-01T00:00:00.000Z",
};
const messaging = (o: Partial<MessagingSource> = {}): MessagingSource => ({
  items: [
    { channel: "sms", used: 86, notCounted: 4, limit: 100 },
    { channel: "whatsapp", used: 12, notCounted: 0, limit: 100 },
  ],
  smsAccountModel: "managed",
  ...o,
});

describe("usageCountersOf", () => {
  it("passes the credits through and counts SMS against the plan's allowance", () => {
    expect(usageCountersOf(ai, messaging(), now)).toEqual({
      aiCredits: {
        tokenPriced: true,
        used: 1_860,
        allowance: 2_000,
        remaining: 140,
        resetsAt: "2026-12-01T00:00:00.000Z",
      },
      texts: { used: 86, limit: 100, ownAccount: false, resetsAt: "2026-12-01T00:00:00.000Z" },
    });
  });

  it("leaves a tile empty when its source could not be read", () => {
    const c = usageCountersOf(null, null, now);
    expect(c.aiCredits).toBeNull();
    expect(c.texts).toBeNull();
    expect(usageCountersOf(ai, messaging({ items: [] }), now).texts).toBeNull();
  });

  it("says an academy on its own SMS account is not limited and counts nothing", () => {
    expect(usageCountersOf(ai, messaging({ smsAccountModel: "byo" }), now).texts).toEqual({
      used: 0,
      limit: null,
      ownAccount: true,
      resetsAt: "2026-12-01T00:00:00.000Z",
    });
  });

  it("keeps an unlimited plan unlimited and never shows a negative count", () => {
    const c = usageCountersOf(
      { ...ai, used: -3, allowance: null, remaining: null },
      messaging({ items: [{ channel: "sms", used: -1, notCounted: 0, limit: null }] }),
      now,
    );
    expect(c.aiCredits).toMatchObject({ used: 0, allowance: null, remaining: null });
    expect(c.texts).toMatchObject({ used: 0, limit: null, ownAccount: false });
  });
});

describe("nextMonthStart", () => {
  it("is the first of the next month at midnight UTC, across a year end", () => {
    expect(nextMonthStart(now)).toBe("2026-12-01T00:00:00.000Z");
    expect(nextMonthStart(new Date("2026-12-31T23:59:59.000Z"))).toBe("2027-01-01T00:00:00.000Z");
  });
});
