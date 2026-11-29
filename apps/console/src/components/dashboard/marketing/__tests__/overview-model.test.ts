import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { AudienceView, CampaignSummary } from "@academorix/api";

import {
  audienceSizes,
  consentRows,
  isDenied,
  latestResults,
  nextScheduled,
  percent,
} from "../overview-model";

const camp = (o: Partial<CampaignSummary> & { results?: Partial<CampaignSummary["results"]> }) =>
  ({
    id: "c1",
    name: "x",
    kind: "bulk",
    state: "sent",
    channels: ["email"],
    audienceLabel: "All",
    recipients: 0,
    sendAt: null,
    sentAt: null,
    createdByName: "A",
    createdAt: "2026-11-01T00:00:00Z",
    ...o,
    results: {
      recipients: 100,
      sent: 100,
      delivered: 80,
      failed: 0,
      skipped: 0,
      opened: 40,
      clicked: 8,
      unsubscribed: 0,
      ...o.results,
    },
  }) as unknown as CampaignSummary;

describe("percent", () => {
  it("rounds and guards zero", () => {
    assert.equal(percent(1, 3), 33);
    assert.equal(percent(1, 0), null);
  });
});

describe("latestResults", () => {
  it("rolls up sent campaigns only", () => {
    const r = latestResults([camp({}), camp({ state: "draft" })]);
    assert.equal(r.campaigns, 1);
    assert.equal(r.deliveredRate, 80);
    assert.equal(r.openRate, 50);
    assert.equal(r.clickRate, 10);
  });
  it("is empty without sends", () => {
    const r = latestResults([]);
    assert.equal(r.openRate, null);
  });
});

describe("nextScheduled", () => {
  const now = new Date("2026-11-19T00:00:00Z");
  it("picks the earliest future scheduled send", () => {
    const n = nextScheduled(
      [
        camp({ id: "a", state: "scheduled", sendAt: "2026-11-25T00:00:00Z" }),
        camp({ id: "b", state: "scheduled", sendAt: "2026-11-20T00:00:00Z" }),
        camp({ id: "c", state: "scheduled", sendAt: "2026-11-01T00:00:00Z" }),
        camp({ id: "d", state: "sent", sendAt: "2026-11-19T10:00:00Z" }),
      ],
      now,
    );
    assert.equal(n?.id, "b");
  });
  it("returns null when none", () => assert.equal(nextScheduled([], now), null));
});

describe("audienceSizes", () => {
  it("orders by size, unsized last", () => {
    const a = (id: string, lastCount: number | null) => ({ id, lastCount }) as AudienceView;
    const r = audienceSizes([a("x", null), a("y", 5), a("z", 9)], 2);
    assert.deepEqual(
      r.top.map((x) => x.id),
      ["z", "y"],
    );
    assert.equal(r.unsized, 1);
    assert.equal(r.total, 3);
  });
});

describe("consentRows", () => {
  it("keeps order and drops missing", () => {
    assert.deepEqual(consentRows({ sms: 3, email: 7 }, ["email", "push", "sms"]), [
      { channel: "email", count: 7 },
      { channel: "sms", count: 3 },
    ]);
  });
});

describe("isDenied", () => {
  it("reads code or status", () => {
    assert.equal(isDenied({ code: "permission_denied" }), true);
    assert.equal(isDenied({ statusCode: 403 }), true);
    assert.equal(isDenied(new Error("x")), false);
    assert.equal(isDenied(null), false);
  });
});
