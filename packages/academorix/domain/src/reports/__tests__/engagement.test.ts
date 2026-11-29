import { describe, expect, it } from "vitest";

import {
  announcementReadRate,
  appActiveFamilies,
  deliveryOutcomes,
  median,
  overallDelivery,
  readTime,
  responseEpisodes,
  responseTime,
} from "../engagement";

const at = (min: number) => new Date(Date.UTC(2026, 9, 1, 8, min)).toISOString();
const FROM = at(0);
const TO = at(600);

describe("median", () => {
  it("is null when empty, the middle when odd, the mean of the middle two when even", () => {
    expect(median([])).toBeNull();
    expect(median([9, 1, 5])).toBe(5);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
});

describe("responseEpisodes", () => {
  it("a family message opens an episode; the next staff message closes it", () => {
    const eps = responseEpisodes([
      { threadId: "t1", senderKind: "guardian", sentAt: at(0) },
      { threadId: "t1", senderKind: "staff", sentAt: at(10) },
    ]);
    expect(eps).toEqual([{ askedAt: at(0), answeredAt: at(10) }]);
  });

  it("further family messages don't restart the clock; staff-first and system notes are ignored", () => {
    const eps = responseEpisodes([
      { threadId: "t1", senderKind: "staff", sentAt: at(0) },
      { threadId: "t1", senderKind: "system", sentAt: at(1) },
      { threadId: "t1", senderKind: "athlete", sentAt: at(5) },
      { threadId: "t1", senderKind: "guardian", sentAt: at(6) },
      { threadId: "t1", senderKind: "staff", sentAt: at(20) },
      { threadId: "t1", senderKind: "guardian", sentAt: at(30) },
    ]);
    expect(eps).toEqual([
      { askedAt: at(5), answeredAt: at(20) },
      { askedAt: at(30), answeredAt: null },
    ]);
  });

  it("keeps threads apart and sorts by time within a thread", () => {
    const eps = responseEpisodes([
      { threadId: "a", senderKind: "staff", sentAt: at(9) },
      { threadId: "a", senderKind: "guardian", sentAt: at(1) },
      { threadId: "b", senderKind: "guardian", sentAt: at(2) },
    ]);
    expect(eps).toContainEqual({ askedAt: at(1), answeredAt: at(9) });
    expect(eps).toContainEqual({ askedAt: at(2), answeredAt: null });
    expect(eps).toHaveLength(2);
  });
});

describe("responseTime", () => {
  it("medians answered episodes in the window and counts the waiting ones", () => {
    const r = responseTime(
      [
        { askedAt: at(0), answeredAt: at(1) },
        { askedAt: at(10), answeredAt: at(13) },
        { askedAt: at(20), answeredAt: null },
        { askedAt: at(700), answeredAt: at(701) },
      ],
      FROM,
      TO,
    );
    expect(r).toEqual({ medianSeconds: 120, answered: 2, waiting: 1 });
  });

  it("is null, not zero, with nothing answered; the window is half-open", () => {
    expect(responseTime([], FROM, TO)).toEqual({ medianSeconds: null, answered: 0, waiting: 0 });
    const edge = responseTime([{ askedAt: TO, answeredAt: null }], FROM, TO);
    expect(edge.waiting).toBe(0);
    expect(responseTime([{ askedAt: FROM, answeredAt: null }], FROM, TO).waiting).toBe(1);
  });
});

describe("readTime", () => {
  it("medians seconds from sent to read for messages sent in the window", () => {
    expect(
      readTime(
        [
          { sentAt: at(0), readAt: at(1) },
          { sentAt: at(5), readAt: at(8) },
          { sentAt: at(900), readAt: at(901) },
        ],
        FROM,
        TO,
      ),
    ).toEqual({ medianSeconds: 120, read: 2 });
    expect(readTime([], FROM, TO)).toEqual({ medianSeconds: null, read: 0 });
  });

  it("never goes negative", () => {
    expect(readTime([{ sentAt: at(5), readAt: at(1) }], FROM, TO).medianSeconds).toBe(0);
  });
});

describe("deliveryOutcomes", () => {
  const d = (channel: string, status: string, count: number, when = at(1)) => ({
    channel,
    status,
    at: when,
    count,
  });

  it("counts delivered and failed per channel; queued and skipped don't attempt", () => {
    const out = deliveryOutcomes(
      [
        d("sms", "delivered", 8),
        d("sms", "failed", 2),
        d("sms", "queued", 5),
        d("email", "sent", 3),
        d("email", "skipped", 9),
        d("push", "bounced", 1),
        d("push", "read", 1, at(900)),
      ],
      FROM,
      TO,
    );
    expect(out.map((c) => c.channel)).toEqual(["email", "push", "sms"]);
    expect(out.find((c) => c.channel === "sms")).toEqual({
      channel: "sms",
      attempted: 10,
      delivered: 8,
      failed: 2,
      rate: 0.8,
    });
    expect(out.find((c) => c.channel === "push")).toMatchObject({ attempted: 1, rate: 0 });
    expect(out.find((c) => c.channel === "email")).toMatchObject({ attempted: 3, rate: 1 });
  });

  it("overallDelivery adds the channels; null rate with no attempts", () => {
    const out = deliveryOutcomes([d("sms", "delivered", 3), d("email", "failed", 1)], FROM, TO);
    expect(overallDelivery(out)).toEqual({
      channel: "all",
      attempted: 4,
      delivered: 3,
      failed: 1,
      rate: 0.75,
    });
    expect(overallDelivery([])).toMatchObject({ attempted: 0, rate: null });
  });
});

describe("announcementReadRate", () => {
  it("is readers over recipients across announcements sent in the window", () => {
    const r = announcementReadRate(
      [
        { sentAt: at(0), recipients: 10, readers: 5 },
        { sentAt: at(5), recipients: 10, readers: 9 },
        { sentAt: at(6), recipients: 0, readers: 0 },
        { sentAt: at(900), recipients: 10, readers: 10 },
      ],
      FROM,
      TO,
    );
    expect(r).toEqual({ announcements: 2, recipients: 20, readers: 14, rate: 0.7 });
  });

  it("caps readers at recipients and is null with none", () => {
    expect(
      announcementReadRate([{ sentAt: at(0), recipients: 2, readers: 5 }], FROM, TO).rate,
    ).toBe(1);
    expect(announcementReadRate([], FROM, TO)).toEqual({
      announcements: 0,
      recipients: 0,
      readers: 0,
      rate: null,
    });
  });
});

describe("appActiveFamilies", () => {
  it("counts distinct guardians seen among the active members", () => {
    expect(appActiveFamilies(["g1", "g2", "g2", "g3"], ["g2", "x", "g3", "g3"])).toEqual({
      families: 3,
      active: 2,
      rate: 2 / 3,
    });
  });

  it("is null with no guardians", () => {
    expect(appActiveFamilies([], ["a"])).toEqual({ families: 0, active: 0, rate: null });
  });
});
