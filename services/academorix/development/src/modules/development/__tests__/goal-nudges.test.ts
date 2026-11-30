import { describe, expect, it } from "vitest";

import { goalNudges, type NudgeGoal } from "../functions/goal-nudges.function";

/* Spec 057 V.44: fortnightly check-in prompts and one "nearly there", positive only. */

const goal = (id: string, over: Partial<NudgeGoal> = {}): NudgeGoal => ({
  id,
  status: "active",
  startedOn: "2026-10-01",
  checkInPromptedOn: null,
  nearlySent: false,
  lastCheckIn: null,
  ...over,
});

describe("goalNudges", () => {
  const today = "2026-10-24";

  it("prompts a check-in after 2 quiet weeks, counted from the latest of start, check-in, prompt", () => {
    const r = goalNudges(
      [
        goal("old"),
        goal("checked", { lastCheckIn: "2026-10-20" }),
        goal("prompted", { checkInPromptedOn: "2026-10-15" }),
        goal("new", { startedOn: "2026-10-12" }),
        goal("exact", { startedOn: "2026-10-10" }),
        goal("done", { status: "achieved" }),
      ],
      new Map(),
      today,
    );
    expect(r).toEqual({ checkIn: ["old", "exact"], nearly: [] });
  });

  it("says 'nearly there' once at 80 %, never once met, instead of a check-in", () => {
    const r = goalNudges(
      [goal("close"), goal("sent", { nearlySent: true }), goal("met"), goal("far")],
      new Map([
        ["close", { pct: 0.85, met: false }],
        ["sent", { pct: 0.9, met: false }],
        ["met", { pct: 1, met: true }],
        ["far", { pct: 0.3, met: false }],
      ]),
      today,
    );
    expect(r.nearly).toEqual(["close"]);
    expect(r.checkIn).toEqual(["sent", "met", "far"]);
  });
});
