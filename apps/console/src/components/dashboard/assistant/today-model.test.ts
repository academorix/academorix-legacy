// Academorix file contract:
// Purpose: pins the Home Today queue grouping.
// Boundary: pure functions only.
// Runtime: node --test

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { readyBrief, todayArea, todayGroups, type TodayJob } from "./today-model.ts";

const job = (id: string, kind: string, status: string, at: string): TodayJob => ({
  id,
  kind,
  status,
  startedAt: at,
  link: status === "sent" ? "/me/notifications" : null,
});

describe("today queue", () => {
  it("maps kinds to areas, unknown to other", () => {
    assert.equal(todayArea("coach_brief"), "attendance");
    assert.equal(todayArea("invoice_reminder"), "money");
    assert.equal(todayArea("campaign_draft"), "marketing");
    assert.equal(todayArea("whatever"), "other");
  });

  it("keeps ready and pending runs of available kinds, newest first", () => {
    const g = todayGroups(
      [
        job("a", "coach_brief", "sent", "2026-11-18"),
        job("b", "coach_brief", "sent", "2026-11-19"),
        job("c", "coach_brief", "failed", "2026-11-19"),
        job("d", "term_report", "pending", "2026-11-20"),
        job("e", "family_weekly", "sent", "2026-11-19"),
      ],
      new Set(["coach_brief", "term_report"]),
    );
    assert.equal(g.length, 1);
    assert.deepEqual(
      g[0]!.items.map((i) => i.id),
      ["d", "b", "a"],
    );
  });

  it("shows nothing when no kind is available", () => {
    assert.deepEqual(todayGroups([job("a", "coach_brief", "sent", "x")], new Set()), []);
  });

  it("picks the newest ready brief", () => {
    assert.equal(
      readyBrief([
        job("a", "coach_brief", "sent", "2026-11-18"),
        job("b", "coach_brief", "sent", "2026-11-19"),
      ])?.id,
      "b",
    );
    assert.equal(readyBrief([job("a", "coach_brief", "pending", "x")]), null);
  });
});
