// Academorix file contract:
// Purpose: pins the Home Today card: the brief once, earlier runs not under Today, grouping by real kind.
// Boundary: pure functions only.
// Runtime: node --test

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  briefPeriod,
  sameLocalDay,
  todayArea,
  todayBrief,
  todayGroups,
  type TodayJob,
} from "./today-model.ts";

// Midday local times, so the day is the same in every time zone the tests run in.
const NOW = new Date(2026, 10, 27, 12, 0, 0);
const at = (day: number, hour = 9) => new Date(2026, 10, day, hour, 0, 0).toISOString();

const job = (id: string, kind: string, status: string, startedAt: string): TodayJob => ({
  id,
  kind,
  status,
  startedAt,
  link: status === "sent" ? "/me/notifications" : null,
});

const ALL = new Set(["coach_brief", "term_report", "family_weekly", "attendance_followup"]);

describe("today card", () => {
  it("files kinds by what they are: the brief is never Attendance, reports are Reports", () => {
    assert.notEqual(todayArea("coach_brief"), "attendance");
    assert.equal(todayArea("term_report"), "reports");
    assert.equal(todayArea("attendance_followup"), "attendance");
    assert.equal(todayArea("invoice_reminder"), "money");
    assert.equal(todayArea("campaign_draft"), "marketing");
    assert.equal(todayArea("whatever"), "other");
  });

  it("shows the morning brief once: never as a group row", () => {
    const jobs = [
      job("b-today", "coach_brief", "sent", at(27, 6)),
      job("b-old", "coach_brief", "sent", at(21, 6)),
      job("t", "term_report", "pending", at(27, 8)),
    ];
    const groups = todayGroups(jobs, ALL, NOW);
    const ids = groups.flatMap((g) => g.items.map((i) => i.id));
    assert.deepEqual(ids, ["t"]);
    assert.equal(todayBrief(jobs, NOW)?.job.id, "b-today");
    assert.deepEqual(
      groups.map((g) => g.area),
      ["reports"],
    );
  });

  it("leaves an earlier day's brief out of Today", () => {
    assert.equal(todayBrief([job("b-old", "coach_brief", "sent", at(21, 6))], NOW), null);
    assert.deepEqual(todayGroups([job("b-old", "coach_brief", "sent", at(21, 6))], ALL, NOW), []);
  });

  it("leaves earlier runs of any kind out of Today", () => {
    assert.deepEqual(todayGroups([job("t", "term_report", "sent", at(26, 9))], ALL, NOW), []);
  });

  it("prefers today's ready brief, else says it is being prepared", () => {
    assert.deepEqual(todayBrief([job("p", "coach_brief", "pending", at(27, 5))], NOW), {
      job: job("p", "coach_brief", "pending", at(27, 5)),
      ready: false,
    });
    const both = [
      job("p", "coach_brief", "pending", at(27, 7)),
      job("r", "coach_brief", "sent", at(27, 6)),
    ];
    assert.equal(todayBrief(both, NOW)?.job.id, "r");
    assert.equal(todayBrief(both, NOW)?.ready, true);
    assert.equal(todayBrief([job("f", "coach_brief", "failed", at(27, 6))], NOW), null);
  });

  it("keeps ready and pending runs of available kinds, newest first, grouped by area", () => {
    const g = todayGroups(
      [
        job("a", "attendance_followup", "sent", at(27, 8)),
        job("b", "attendance_followup", "sent", at(27, 10)),
        job("c", "attendance_followup", "failed", at(27, 11)),
        job("d", "term_report", "pending", at(27, 9)),
        job("e", "not_listed", "sent", at(27, 9)),
      ],
      ALL,
      NOW,
    );
    assert.deepEqual(
      g.map((x) => [x.area, x.items.map((i) => i.id)]),
      [
        ["attendance", ["b", "a"]],
        ["reports", ["d"]],
      ],
    );
  });

  it("shows nothing when no kind is available", () => {
    assert.deepEqual(todayGroups([job("a", "term_report", "sent", at(27))], new Set(), NOW), []);
  });

  it("compares local calendar days and names the brief's server period", () => {
    assert.equal(sameLocalDay(at(27, 0), NOW), true);
    assert.equal(sameLocalDay(at(26, 23), NOW), false);
    assert.equal(sameLocalDay("not a date", NOW), false);
    assert.equal(briefPeriod({ startedAt: "2026-11-27T03:00:00.000Z" }), "2026-11-27");
  });
});
