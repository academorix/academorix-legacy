import { describe, expect, it } from "vitest";

import { validateMatchLogEvent, type MatchLogEvent } from "../events";
import { fairMinutes, fairMinutesReminderDue } from "../fair-minutes";
import { milestonesFor } from "../milestones";
import { minutesFromLog } from "../minutes";
import {
  emptyMatchQueue,
  enqueueMatchEvent,
  markQueueSynced,
  mergeMatchLog,
  nextMatchBatch,
  persistableMatchQueue,
  voidInMatchQueue,
  type QueuedMatchEvent,
} from "../offline-queue";
import { matchOutcome, matchState, scoreFromLog, scorersFromLog } from "../score";

let n = 0;
const ev = (over: Partial<MatchLogEvent>): MatchLogEvent => {
  n += 1;
  return {
    id: `mev_${n}`,
    clientEventId: `c${n}`,
    kind: "note",
    minute: 0,
    period: 1,
    side: null,
    athleteId: null,
    assistAthleteId: null,
    inAthleteId: null,
    outAthleteId: null,
    card: null,
    onPitch: [],
    noteText: null,
    recordedAt: new Date(2026, 10, 12, 10, 0, n).toISOString(),
    voidedAt: null,
    ...over,
  };
};
const goal = (side: "ours" | "theirs", minute: number, athleteId: string | null = null) =>
  ev({ kind: "goal", side, minute, athleteId });

describe("score from the log", () => {
  it("counts goals for and against, voided goals left out", () => {
    const log = [
      ev({ kind: "kickoff", onPitch: ["a", "b"] }),
      goal("ours", 5, "a"),
      goal("theirs", 9),
      { ...goal("ours", 12, "b"), voidedAt: "2026-11-12T10:20:00.000Z" },
      goal("ours", 30, "a"),
    ];
    expect(scoreFromLog(log)).toEqual({ ours: 2, theirs: 1 });
    expect(matchOutcome(scoreFromLog(log))).toBe("W");
    const s = scorersFromLog(log);
    expect(s.goals.get("a")).toBe(2);
    expect(s.goals.has("b")).toBe(false);
  });

  it("phase follows kickoff, period end and full time", () => {
    const k = ev({ kind: "kickoff", onPitch: ["a"] });
    expect(matchState([]).phase).toBe("not_started");
    expect(matchState([k]).phase).toBe("live");
    const pe = ev({ kind: "period_end", minute: 30 });
    expect(matchState([k, pe])).toMatchObject({ phase: "break", minute: 30, period: 1 });
    const k2 = ev({ kind: "kickoff", minute: 30, period: 2 });
    const ft = ev({ kind: "full_time", minute: 60, period: 2 });
    expect(matchState([k, pe, k2, ft]).phase).toBe("full_time");
  });
});

describe("minutes from the log", () => {
  it("counts starters, substitutions and both halves", () => {
    const log = [
      ev({ kind: "kickoff", minute: 0, onPitch: ["a", "b", "c"] }),
      ev({ kind: "substitution", minute: 20, outAthleteId: "c", inAthleteId: "d" }),
      ev({ kind: "period_end", minute: 30 }),
      ev({ kind: "kickoff", minute: 30, period: 2 }),
      ev({ kind: "substitution", minute: 45, period: 2, outAthleteId: "a", inAthleteId: "c" }),
      ev({ kind: "full_time", minute: 60, period: 2 }),
    ];
    const r = minutesFromLog(log);
    expect(Object.fromEntries(r.minutes)).toEqual({ a: 45, b: 60, c: 35, d: 40 });
    expect([...r.appeared].sort()).toEqual(["a", "b", "c", "d"]);
    expect(r.onPitch.size).toBe(0);
  });

  it("counts open stints up to now while the match runs; a voided sub is ignored", () => {
    const log = [
      ev({ kind: "kickoff", minute: 0, onPitch: ["a", "b"] }),
      {
        ...ev({ kind: "substitution", minute: 10, outAthleteId: "a", inAthleteId: "c" }),
        voidedAt: "x",
      },
    ];
    const r = minutesFromLog(log, 25);
    expect(Object.fromEntries(r.minutes)).toEqual({ a: 25, b: 25 });
    expect(r.appeared.has("c")).toBe(false);
  });
});

describe("fair minutes", () => {
  it("lists who is behind and suggests a swap", () => {
    const report = fairMinutes({
      available: ["a", "b", "c", "d"],
      minutes: new Map([
        ["a", 40],
        ["b", 40],
        ["c", 5],
      ]),
      onPitch: new Set(["a", "b"]),
      now: 40,
      matchLength: 60,
    });
    expect(report.target).toBe(30);
    expect(report.behind.map((r) => r.athleteId)).toEqual(["d", "c"]);
    expect(report.suggestion).toEqual({ inAthleteId: "d", outAthleteId: "a" });
    expect(report.rows.find((r) => r.athleteId === "d")?.atRisk).toBe(true);
    expect(report.met).toBe(2);
    expect(fairMinutesReminderDue(report, 40, null)).toBe(true);
    expect(fairMinutesReminderDue(report, 40, 35)).toBe(false);
    expect(fairMinutesReminderDue(report, 45, 35)).toBe(true);
  });

  it("no suggestion when nobody is behind", () => {
    const r = fairMinutes({
      available: ["a"],
      minutes: new Map([["a", 60]]),
      onPitch: new Set(["a"]),
      now: 60,
      matchLength: 60,
    });
    expect(r.behind).toEqual([]);
    expect(r.suggestion).toBeNull();
    expect(fairMinutesReminderDue(r, 60, null)).toBe(false);
  });
});

describe("milestones", () => {
  const base = { athleteId: "a", fixtureId: "f1", awarded: new Set<string>() };
  it("first goal, tenth appearance and a hat-trick", () => {
    expect(
      milestonesFor({
        ...base,
        before: { appearances: 9, goals: 0 },
        fixture: { appeared: true, goals: 3 },
      }),
    ).toEqual(["first_goal", "ten_appearances", "hat_trick"]);
  });
  it("each only once", () => {
    expect(
      milestonesFor({
        ...base,
        awarded: new Set(["first_goal", "ten_appearances", "hat_trick:f1"]),
        before: { appearances: 9, goals: 0 },
        fixture: { appeared: true, goals: 3 },
      }),
    ).toEqual([]);
    expect(
      milestonesFor({
        ...base,
        before: { appearances: 10, goals: 2 },
        fixture: { appeared: true, goals: 1 },
      }),
    ).toEqual([]);
    // A hat-trick in another fixture is a new one.
    expect(
      milestonesFor({
        ...base,
        fixtureId: "f2",
        awarded: new Set(["hat_trick:f1"]),
        before: { appearances: 12, goals: 5 },
        fixture: { appeared: true, goals: 3 },
      }),
    ).toEqual(["hat_trick"]);
  });
});

describe("offline queue", () => {
  const q = (id: string, over: Partial<QueuedMatchEvent> = {}): QueuedMatchEvent => ({
    fixtureId: "f1",
    clientEventId: id,
    kind: "goal",
    minute: 3,
    period: 1,
    side: "ours",
    athleteId: "a",
    assistAthleteId: null,
    inAthleteId: null,
    outAthleteId: null,
    card: null,
    onPitch: [],
    noteText: null,
    recordedAt: "2026-11-12T10:00:00.000Z",
    ...over,
  });
  it("keeps a tap once, merges with the server (server wins) and drops what synced", () => {
    let queue = emptyMatchQueue();
    queue = enqueueMatchEvent(queue, {
      op: "event",
      clientEventId: "x1",
      fixtureId: "f1",
      event: q("x1"),
    });
    queue = enqueueMatchEvent(queue, {
      op: "event",
      clientEventId: "x1",
      fixtureId: "f1",
      event: q("x1"),
    });
    queue = enqueueMatchEvent(queue, {
      op: "event",
      clientEventId: "x2",
      fixtureId: "f1",
      event: q("x2"),
    });
    expect(queue.items).toHaveLength(2);
    expect(nextMatchBatch(queue, "f1").map((e) => e.clientEventId)).toEqual(["x1", "x2"]);
    const server = [
      ev({ id: "mev_s1", clientEventId: "x1", kind: "goal", side: "ours", athleteId: "a" }),
    ];
    const merged = mergeMatchLog(server, queue, "f1");
    expect(merged.map((e) => [e.clientEventId, e.pending])).toEqual([
      ["x1", false],
      ["x2", true],
    ]);
    queue = markQueueSynced(queue, ["x1"]);
    expect(queue.items.map((x) => x.clientEventId)).toEqual(["x2"]);
  });

  it("voids: a queued event is dropped, a synced one queues a void", () => {
    let queue = enqueueMatchEvent(emptyMatchQueue(), {
      op: "event",
      clientEventId: "x3",
      fixtureId: "f1",
      event: q("x3"),
    });
    queue = voidInMatchQueue(queue, { clientEventId: "x3", eventId: null, fixtureId: "f1" });
    expect(queue.items).toEqual([]);
    queue = voidInMatchQueue(queue, { clientEventId: "x1", eventId: "mev_s1", fixtureId: "f1" });
    expect(queue.items[0]).toMatchObject({ op: "void", eventId: "mev_s1" });
    const server = [ev({ id: "mev_s1", clientEventId: "x1", kind: "goal", side: "ours" })];
    expect(scoreFromLog(mergeMatchLog(server, queue, "f1"))).toEqual({ ours: 0, theirs: 0 });
  });

  it("what is written to the device carries no note text", () => {
    let queue = enqueueMatchEvent(emptyMatchQueue(), {
      op: "event",
      clientEventId: "n1",
      fixtureId: "f1",
      event: q("n1", { kind: "note", side: null, athleteId: null, noteText: "Keep shape" }),
    });
    queue = enqueueMatchEvent(queue, {
      op: "event",
      clientEventId: "g1",
      fixtureId: "f1",
      event: q("g1"),
    });
    const saved = persistableMatchQueue(queue);
    expect(JSON.stringify(saved)).not.toContain("Keep shape");
    expect(saved.items.map((x) => x.clientEventId)).toEqual(["g1"]);
  });
});

describe("event validation", () => {
  const base = {
    kind: "goal" as const,
    minute: 10,
    period: 1,
    side: "theirs" as const,
    athleteId: null,
    assistAthleteId: null,
    inAthleteId: null,
    outAthleteId: null,
    card: null,
    noteText: null,
    onPitch: [] as string[],
  };
  it("never names the other team's players", () => {
    expect(validateMatchLogEvent(base)).toBeNull();
    expect(validateMatchLogEvent({ ...base, athleteId: "x" })).toMatch(/never named/);
  });
  it("checks substitutions, cards, notes and minutes", () => {
    expect(validateMatchLogEvent({ ...base, kind: "substitution", side: null })).toMatch(/came on/);
    expect(validateMatchLogEvent({ ...base, kind: "card", side: null, athleteId: "a" })).toMatch(
      /card/,
    );
    expect(validateMatchLogEvent({ ...base, kind: "note", side: null })).toMatch(/note/);
    expect(validateMatchLogEvent({ ...base, minute: 500 })).toMatch(/minute/);
  });
});
