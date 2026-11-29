import { describe, expect, it } from "vitest";

import { emptyBoardContent, parseBoardContent } from "../schema";
import {
  athleteBoardView,
  boardPlanContext,
  drillPlanUsage,
  formationLineupUsage,
  lineupFormationIn,
  planBlocksIn,
  mayShareWithAthletes,
  staffOnlyNoteCount,
  type PlanForContext,
} from "../sharing";

function boardWithNotes() {
  const c = emptyBoardContent("field", "football-11");
  const layerId = c.layers[0]!.id;
  return {
    ...c,
    notes: [
      { id: "n1", layerId, x: 10, y: 10, text: "Press the 6 together", staffOnly: true },
      { id: "n2", layerId, x: 20, y: 20, text: "Start here" },
      { id: "n3", layerId, x: 30, y: 30, text: "Sara is tired", staffOnly: false },
    ],
    frames: [
      {
        id: "f1",
        durationMs: 1000,
        positions: {},
        patches: { n1: { text: "Hold", x: 11, y: 11 }, n2: { visible: false } },
        label: null,
      },
    ],
  };
}

describe("staff-only notes on a shared board", () => {
  it("parses a note's staff-only flag and keeps boards without it valid", () => {
    const parsed = parseBoardContent(boardWithNotes());
    expect(parsed.notes.map((n) => n.staffOnly)).toEqual([true, undefined, false]);
  });

  it("leaves staff-only notes out of the athlete view, with their step positions and patches", () => {
    const view = athleteBoardView(boardWithNotes());
    expect(view.notes.map((n) => n.id)).toEqual(["n2", "n3"]);
    expect(Object.keys(view.frames[0]!.patches ?? {})).toEqual(["n2"]);
    expect(JSON.stringify(view)).not.toContain("Press the 6 together");
    expect(JSON.stringify(view)).not.toContain("Hold");
  });

  it("returns the same board when nothing is staff only, and counts what sharing leaves out", () => {
    const c = emptyBoardContent("field", "football-11");
    expect(athleteBoardView(c)).toBe(c);
    expect(staffOnlyNoteCount(boardWithNotes())).toBe(1);
    expect(staffOnlyNoteCount(c)).toBe(0);
  });

  it("never shares a board opened from a video moment", () => {
    expect(mayShareWithAthletes("video")).toBe(false);
    expect(mayShareWithAthletes("studio")).toBe(true);
    expect(mayShareWithAthletes(null)).toBe(true);
  });
});

const plan = (over: Partial<PlanForContext>): PlanForContext => ({
  id: "spl_a",
  title: "Tuesday",
  eventId: null,
  startsAt: null,
  updatedAt: "2026-11-20T10:00:00.000Z",
  blocks: [
    { id: "b1", phase: "warm_up", title: "Rondo", durationMin: 15, drillId: "drl_r" },
    { id: "b2", phase: "drill", title: "Press in pairs", durationMin: 20, drillId: "drl_p" },
  ],
  ...over,
});

describe("the plan a drill's board belongs to", () => {
  const now = new Date("2026-11-28T12:00:00.000Z");

  it("has none for a free board or a drill no plan uses", () => {
    expect(boardPlanContext(null, [plan({})], now)).toBeNull();
    expect(boardPlanContext("drl_x", [plan({})], now)).toBeNull();
  });

  it("marks the block drawn on this board and totals the minutes", () => {
    const c = boardPlanContext("drl_p", [plan({})], now)!;
    expect(c.planId).toBe("spl_a");
    expect(c.minutes).toBe(35);
    expect(c.blocks.map((b) => [b.id, b.onThisBoard])).toEqual([
      ["b1", false],
      ["b2", true],
    ]);
  });

  it("prefers the next session, then the latest past one, then the plan edited last", () => {
    const past = plan({ id: "spl_past", startsAt: "2026-11-25T16:00:00.000Z", eventId: "evt_1" });
    const next = plan({ id: "spl_next", startsAt: "2026-12-02T16:00:00.000Z", eventId: "evt_2" });
    const later = plan({ id: "spl_later", startsAt: "2026-12-09T16:00:00.000Z" });
    const loose = plan({ id: "spl_loose", updatedAt: "2026-11-27T10:00:00.000Z" });
    expect(boardPlanContext("drl_p", [loose, past, later, next], now)?.planId).toBe("spl_next");
    expect(boardPlanContext("drl_p", [loose, past], now)?.planId).toBe("spl_past");
    expect(boardPlanContext("drl_p", [plan({}), loose], now)?.planId).toBe("spl_loose");
  });
});

describe("usage counts", () => {
  it("counts each plan once per drill it uses", () => {
    const usage = drillPlanUsage([
      plan({}),
      plan({
        blocks: [
          { id: "x", phase: "drill", title: "a", durationMin: 5, drillId: "drl_p" },
          { id: "y", phase: "drill", title: "b", durationMin: 5, drillId: "drl_p" },
          { id: "z", phase: "game", title: "c", durationMin: 5, drillId: null },
        ],
      }),
    ]);
    expect(usage.get("drl_p")).toBe(2);
    expect(usage.get("drl_r")).toBe(1);
    expect(usage.has("null")).toBe(false);
  });

  it("counts lineups per formation", () => {
    const usage = formationLineupUsage([
      { formationId: "fmn_a" },
      { formationId: "fmn_a" },
      { formationId: "4-3-3" },
      { formationId: null },
    ]);
    expect(usage.get("fmn_a")).toBe(2);
    expect(usage.get("4-3-3")).toBe(1);
  });
});

describe("reading stored plans and lineups without trusting their shape", () => {
  it("keeps well-formed blocks and leaves the rest out", () => {
    expect(
      planBlocksIn({
        blocks: [
          { id: "b1", phase: "drill", title: "Press", durationMin: 20, drillId: "drl_p" },
          { id: "b2", phase: "nap", title: "x", durationMin: 5, drillId: null },
          { id: "b3", phase: "game", title: "Game", durationMin: 15 },
          "b4",
        ],
      }),
    ).toEqual([
      { id: "b1", phase: "drill", title: "Press", durationMin: 20, drillId: "drl_p" },
      { id: "b3", phase: "game", title: "Game", durationMin: 15, drillId: null },
    ]);
    expect(planBlocksIn(null)).toEqual([]);
    expect(planBlocksIn({ blocks: "x" })).toEqual([]);
  });

  it("reads a lineup's formation id", () => {
    expect(lineupFormationIn({ formationId: "fmn_a" })).toBe("fmn_a");
    expect(lineupFormationIn({ formationId: "" })).toBeNull();
    expect(lineupFormationIn({})).toBeNull();
    expect(lineupFormationIn(7)).toBeNull();
  });
});
