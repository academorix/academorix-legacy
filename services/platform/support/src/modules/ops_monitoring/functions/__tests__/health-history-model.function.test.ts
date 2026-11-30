import { describe, expect, it } from "vitest";

import {
  historyDays,
  sampleHour,
  sampleTrouble,
  toSample,
} from "../../../support/functions/health-history-model.function";

const now = new Date("2026-11-11T15:42:10Z");

describe("health history (I3)", () => {
  it("keeps counts only, summed across channels and kinds, at the hour", () => {
    const s = toSample(
      {
        deliveries: {
          failed24h: [
            { channel: "email", count: 3 },
            { channel: "push", count: 2 },
          ],
          overdueQueued: 4,
          failedJobs24h: [{ kind: "import", count: 1 }],
        },
        platform: { state: "operational" },
        openTickets: 6,
      },
      now,
    );
    expect(s).toEqual({
      sampledAt: "2026-11-11T15:00:00.000Z",
      platform: "operational",
      failedDeliveries: 5,
      overdueQueued: 4,
      failedJobs: 1,
      openTickets: 6,
    });
  });

  it("an unanswered part stays unknown, not zero", () => {
    expect(toSample({ deliveries: null, platform: null, openTickets: null }, now)).toMatchObject({
      platform: null,
      failedDeliveries: null,
      overdueQueued: null,
      failedJobs: null,
      openTickets: null,
    });
  });

  it("one row per hour, whatever the minute", () => {
    expect(sampleHour(new Date("2026-11-11T15:59:59Z")).toISOString()).toBe(
      "2026-11-11T15:00:00.000Z",
    );
  });

  it("days are clamped to 1…14, default 7", () => {
    expect(historyDays(undefined)).toBe(7);
    expect(historyDays(0)).toBe(1);
    expect(historyDays(90)).toBe(14);
    expect(historyDays(3.7)).toBe(3);
    expect(historyDays(Number.NaN)).toBe(7);
  });

  it("trouble is maintenance or any failure / backlog; open tickets alone are not", () => {
    const ok = toSample(
      {
        deliveries: { failed24h: [], overdueQueued: 0, failedJobs24h: [] },
        platform: { state: "operational" },
        openTickets: 9,
      },
      now,
    );
    expect(sampleTrouble(ok)).toBe(false);
    expect(sampleTrouble({ ...ok, platform: "maintenance" })).toBe(true);
    expect(sampleTrouble({ ...ok, failedDeliveries: 1 })).toBe(true);
    expect(sampleTrouble({ ...ok, overdueQueued: 2 })).toBe(true);
    expect(sampleTrouble({ ...ok, failedJobs: 1 })).toBe(true);
  });
});
