import { describe, expect, it } from "vitest";

import type { Id } from "../../core/ids";
import type { ScheduledEvent } from "../../scheduling/schedule";
import {
  applySuggestion,
  approvedSuggestionValues,
  canTransitionConnection,
  checkCanConnect,
  checkEptsEligible,
  checkSuggestionDecision,
  matchWearableSession,
  suggestAttributeDeltas,
  sumLoad,
  weekStartUtc,
  weeklyLoad,
  type WearableMetrics,
} from "../wearables";

const ev = (over: Partial<ScheduledEvent> & Pick<ScheduledEvent, "id" | "startsAt" | "endsAt">) =>
  ({
    kind: "training",
    status: "scheduled",
    teamId: "tea_u12" as Id<"team">,
    ...over,
  }) as ScheduledEvent;

const metrics = (over: Partial<WearableMetrics> = {}): WearableMetrics => ({
  durationS: 5400,
  playingTimeS: 4800,
  distanceM: 6000,
  hsrPlusM: 600,
  sprintCount: 10,
  maxSprintSpeedMps: 8,
  avgSprintSpeedMps: 7,
  accelerationS: 2.2,
  runCount: 40,
  stopAndGo: 6,
  shotCount: 4,
  maxShotSpeedMps: 22,
  avgShotSpeedMps: 18,
  passCount: 30,
  activityPct: 55,
  rating: 3.5,
  splits: [],
  ...over,
});

describe("checkCanConnect", () => {
  it("allows football athletes only", () => {
    expect(checkCanConnect("footbar", ["football"])).toBeNull();
    expect(checkCanConnect("footbar", ["swimming", "football"])).toBeNull();
    expect(checkCanConnect("footbar", ["swimming"])).toMatch(/only available to Football/);
    expect(checkCanConnect("footbar", [])).toMatch(/enrollment/);
  });
});

describe("connection status machine", () => {
  it("connected → needs_reconnect → connected; revoked can be re-consented", () => {
    expect(canTransitionConnection("connected", "needs_reconnect")).toBe(true);
    expect(canTransitionConnection("needs_reconnect", "connected")).toBe(true);
    expect(canTransitionConnection("revoked", "connected")).toBe(true);
    expect(canTransitionConnection("revoked", "needs_reconnect")).toBe(false);
    expect(canTransitionConnection("connected", "connected")).toBe(false);
  });
});

describe("matchWearableSession", () => {
  const training = ev({
    id: "evt_t" as Id<"event">,
    startsAt: "2026-09-20T16:00:00Z",
    endsAt: "2026-09-20T17:30:00Z",
  });
  const match = ev({
    id: "evt_m" as Id<"event">,
    kind: "match",
    startsAt: "2026-09-21T10:00:00Z",
    endsAt: "2026-09-21T11:30:00Z",
  });

  it("attaches to the overlapping event of the athlete's team", () => {
    const m = matchWearableSession(
      { startsAt: "2026-09-20T15:55:00Z", endsAt: "2026-09-20T17:25:00Z" },
      ["tea_u12"],
      [training, match],
    );
    expect(m).toEqual({
      kind: "event",
      eventId: "evt_t",
      eventKind: "training",
      teamId: "tea_u12",
      overlap: 1,
    });
  });

  it("tolerates warm-up before the start (15 min padding)", () => {
    const m = matchWearableSession(
      { startsAt: "2026-09-21T09:40:00Z", endsAt: "2026-09-21T10:20:00Z" },
      ["tea_u12"],
      [match],
    );
    expect(m.kind).toBe("event");
  });

  it("ignores other teams, cancelled events and thin overlaps → own training", () => {
    const other = { ...training, teamId: "tea_other" as Id<"team"> };
    const cancelled = { ...training, status: "cancelled" as const };
    const window = { startsAt: "2026-09-20T16:00:00Z", endsAt: "2026-09-20T17:30:00Z" };
    expect(matchWearableSession(window, ["tea_u12"], [other])).toEqual({ kind: "own_training" });
    expect(matchWearableSession(window, ["tea_u12"], [cancelled])).toEqual({
      kind: "own_training",
    });
    // 10 minutes overlapping a 90-minute run (after padding: 25 of 90 min < 50 %)
    expect(
      matchWearableSession(
        { startsAt: "2026-09-20T17:35:00Z", endsAt: "2026-09-20T19:05:00Z" },
        ["tea_u12"],
        [training],
      ),
    ).toEqual({ kind: "own_training" });
    expect(
      matchWearableSession(
        { startsAt: "2026-09-22T08:00:00Z", endsAt: "2026-09-22T09:00:00Z" },
        ["tea_u12"],
        [training],
      ),
    ).toEqual({
      kind: "own_training",
    });
  });

  it("prefers the larger overlap", () => {
    const a = ev({
      id: "evt_a" as Id<"event">,
      startsAt: "2026-09-20T16:00:00Z",
      endsAt: "2026-09-20T17:00:00Z",
    });
    const b = ev({
      id: "evt_b" as Id<"event">,
      startsAt: "2026-09-20T16:30:00Z",
      endsAt: "2026-09-20T18:30:00Z",
    });
    const m = matchWearableSession(
      { startsAt: "2026-09-20T16:45:00Z", endsAt: "2026-09-20T18:15:00Z" },
      new Set(["tea_u12"]),
      [a, b],
    );
    expect(m.kind === "event" && m.eventId).toBe("evt_b");
  });
});

describe("load", () => {
  it("sums sessions and buckets by UTC week (Monday start)", () => {
    expect(weekStartUtc(new Date("2026-09-27T23:00:00Z")).toISOString()).toBe(
      "2026-09-21T00:00:00.000Z",
    );
    const s = [
      {
        startsAt: "2026-09-22T16:00:00Z",
        metrics: metrics({
          distanceM: 5000,
          hsrPlusM: 400,
          sprintCount: 8,
          maxSprintSpeedMps: 7.5,
        }),
      },
      {
        startsAt: "2026-09-24T16:00:00Z",
        metrics: metrics({
          distanceM: 6000,
          hsrPlusM: null,
          sprintCount: 2,
          maxSprintSpeedMps: 8.1,
        }),
      },
      { startsAt: "2026-09-15T16:00:00Z", metrics: metrics({ distanceM: 1000 }) },
    ];
    expect(sumLoad(s.slice(0, 2))).toMatchObject({
      sessions: 2,
      distanceM: 11000,
      hsrPlusM: 400,
      sprints: 10,
      maxSprintSpeedMps: 8.1,
    });
    const weeks = weeklyLoad(s, new Date("2026-09-27T12:00:00Z"), 3);
    expect(weeks.map((w) => w.distanceM)).toEqual([0, 1000, 11000]);
  });
});

describe("suggestAttributeDeltas", () => {
  const fast = [8.9, 9.1, 8.8, 7.0].map((v) =>
    metrics({ maxSprintSpeedMps: v, accelerationS: 1.9 }),
  );

  it("suggests a PAC increase from fast sprints, capped at 5 per step", () => {
    const [pac] = suggestAttributeDeltas("football", "footbar", { pac: 60, sho: 70 }, fast).filter(
      (s) => s.attribute === "pac",
    );
    expect(pac).toMatchObject({ attribute: "pac", from: 60, to: 65 });
    expect(pac!.evidence.map((e) => e.metric)).toEqual(["max_sprint_speed", "acceleration"]);
  });

  it("suggests nothing below the minimum sessions or inside the noise gap", () => {
    expect(suggestAttributeDeltas("football", "footbar", { pac: 60 }, fast.slice(0, 2))).toEqual(
      [],
    );
    const all = suggestAttributeDeltas("football", "footbar", { pac: 88, sho: 60 }, fast);
    expect(all.find((s) => s.attribute === "pac")).toBeUndefined();
  });

  it("suggests SHO from shot speed and volume, and can go down", () => {
    const weak = [13, 14, 12.5].map((v) => metrics({ maxShotSpeedMps: v, shotCount: 1 }));
    const [sho] = suggestAttributeDeltas("football", "footbar", { sho: 80 }, weak);
    expect(sho).toMatchObject({ attribute: "sho", from: 80, to: 75 });
  });

  it("judges youth against age-relative norms", () => {
    const kid = [5.4, 5.6, 5.5].map((v) => metrics({ maxSprintSpeedMps: v, accelerationS: null }));
    // Against adult norms the same sprints read as slow…
    expect(suggestAttributeDeltas("football", "footbar", { pac: 60 }, kid)[0]).toMatchObject({
      to: 55,
    });
    const [pac] = suggestAttributeDeltas("football", "footbar", { pac: 60 }, kid, 9);
    expect(pac).toMatchObject({ from: 60, to: 65 });
  });

  it("only touches attributes the sport's card defines", () => {
    expect(suggestAttributeDeltas("swimming", "footbar", { pac: 50 }, fast)).toEqual([]);
  });
});

describe("suggestion review", () => {
  it("requires a coach and a pending suggestion", () => {
    expect(checkSuggestionDecision({ status: "pending" }, { isCoach: false })).toMatch(/coach/);
    expect(checkSuggestionDecision({ status: "approved" }, { isCoach: true })).toMatch(
      /already approved/,
    );
    expect(checkSuggestionDecision({ status: "pending" }, { isCoach: true })).toBeNull();
  });

  it("pre-fills only approved, unsaved suggestions (latest decision wins)", () => {
    const base = { enrollmentId: "enr_1", from: 60, decidedAt: "2026-09-20T00:00:00Z" } as const;
    const list = [
      { ...base, status: "approved" as const, attribute: "pac", to: 65 },
      { ...base, status: "pending" as const, attribute: "sho", to: 70 },
      {
        ...base,
        status: "approved" as const,
        attribute: "sho",
        to: 63,
        enrollmentId: "enr_2" as const,
      },
    ];
    expect(
      approvedSuggestionValues(list, { id: "enr_1", attributes: { pac: 60, sho: 60 } }),
    ).toEqual({ pac: 65 });
    expect(approvedSuggestionValues(list, { id: "enr_1", attributes: { pac: 65 } })).toEqual({});
  });

  it("never applies an unapproved suggestion", () => {
    expect(() =>
      applySuggestion({ pac: 60 }, { status: "pending", attribute: "pac", to: 65 }),
    ).toThrow();
    expect(
      applySuggestion({ pac: 60, sho: 50 }, { status: "approved", attribute: "pac", to: 65 }),
    ).toEqual({ pac: 65, sho: 50 });
  });
});

describe("checkEptsEligible", () => {
  it("allows game sessions only", () => {
    expect(checkEptsEligible({ activity: "match" })).toBeNull();
    expect(checkEptsEligible({ activity: "small_sided" })).toBeNull();
    expect(checkEptsEligible({ activity: "training" })).toMatch(/matches/);
  });
});
