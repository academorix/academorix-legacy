// Academorix file contract:
// Purpose: pins the Home Today card: the brief once, earlier runs not under Today, grouping by real kind; presence decided once (no layout shift).
// Boundary: pure functions only.
// Runtime: node --test

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  briefPeriod,
  decideToday,
  sameLocalDay,
  todayArea,
  todayBootSettled,
  todayBrief,
  todayGroups,
  todayPresence,
  todaySlotView,
  todayState,
  type TodayJob,
  type TodayReads,
  type TodayState,
} from "../today-model.ts";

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

// --- the slot: presence decided once, never mount-then-unmount ----------------------------------

const reads = (over: {
  availability?: Partial<TodayReads["availability"]>;
  workflows?: Partial<TodayReads["workflows"]>;
  jobs?: Partial<TodayReads["jobs"]>;
}): TodayReads => ({
  availability: { settled: true, available: true, ...over.availability },
  workflows: { settled: true, kinds: ALL, ...over.workflows },
  jobs: { settled: true, failed: false, list: [], ...over.jobs },
});

const S = {
  deciding: todayState(reads({ availability: { settled: false, available: false } }), NOW),
  off: todayState(reads({ availability: { available: false } }), NOW),
  loading: todayState(reads({ jobs: { settled: false } }), NOW),
  failed: todayState(reads({ jobs: { failed: true } }), NOW),
  empty: todayState(reads({ jobs: { list: [job("old", "term_report", "sent", at(26))] } }), NOW),
  brief: todayState(reads({ jobs: { list: [job("b", "coach_brief", "sent", at(27, 6))] } }), NOW),
  runs: todayState(reads({ jobs: { list: [job("t", "term_report", "pending", at(27, 8))] } }), NOW),
} satisfies Record<string, TodayState>;

describe("today slot", () => {
  it("reads the state from the three answers, AI first", () => {
    assert.equal(S.deciding.status, "deciding");
    assert.equal(S.off.status, "off");
    assert.equal(S.loading.status, "loading");
    assert.equal(todayState(reads({ workflows: { settled: false } }), NOW).status, "loading");
    assert.equal(S.failed.status, "failed");
    assert.deepEqual(S.empty, { status: "known", brief: null, groups: [] });
    assert.equal(S.brief.status === "known" && S.brief.brief?.job.id, "b");
    // AI off wins over anything the runs say: no Today at all.
    assert.equal(
      todayState(reads({ availability: { available: false }, jobs: { failed: true } }), NOW).status,
      "off",
    );
  });

  it("holds the home body only while presence is unanswered", () => {
    assert.equal(todayBootSettled(S.deciding), false);
    assert.equal(todayBootSettled(S.loading), false);
    for (const s of [S.off, S.failed, S.empty, S.brief, S.runs])
      assert.equal(todayBootSettled(s), true);
  });

  it("paints nothing from the first render when today is known to be empty, or AI is off", () => {
    assert.equal(todayPresence(S.empty), "none");
    assert.equal(todayPresence(S.off), "none");
    assert.equal(todaySlotView(todayPresence(S.empty), S.empty), "none");
    assert.equal(todaySlotView(todayPresence(S.off), S.off), "none");
  });

  it("reserves the card when something waits today, while it loads, or when the read failed", () => {
    assert.equal(todaySlotView(todayPresence(S.brief), S.brief), "card");
    assert.equal(todaySlotView(todayPresence(S.runs), S.runs), "card");
    assert.equal(todaySlotView(todayPresence(S.loading), S.loading), "skeleton");
    assert.equal(todaySlotView(todayPresence(S.failed), S.failed), "error");
  });

  it("never mounts then unmounts, nor pops in later: presence is the first render's, kept", () => {
    const all = Object.values(S);
    for (const first of all) {
      const presence = todayPresence(first);
      const firstView = todaySlotView(presence, first);
      for (const later of all) {
        const view = todaySlotView(presence, later);
        // Painted stays painted (same fixed-height panel); absent stays absent.
        assert.equal(view === "none", firstView === "none", `${first.status} → ${later.status}`);
      }
    }
    // A reserved card whose day turns out empty keeps its box: the compact line, not a collapse.
    assert.equal(todaySlotView(todayPresence(S.loading), S.empty), "empty");
    assert.equal(todaySlotView(todayPresence(S.brief), S.off), "empty");
    // An absent one stays absent when a run arrives later (next visit, and Needs you, show it).
    assert.equal(todaySlotView(todayPresence(S.empty), S.runs), "none");
    // Not answered at first paint (the wait ran out): AI unknown is never guessed into a box.
    assert.equal(todaySlotView(todayPresence(S.deciding), S.brief), "none");
  });
});

describe("today slot and Needs you (D2: the covered brief is decided once)", () => {
  const all = Object.entries(S);
  // A brief prepared later today, after the first paint (same server period as "b").
  const laterBrief = todayState(
    reads({ jobs: { list: [job("b2", "coach_brief", "sent", at(27, 11))] } }),
    NOW,
  );

  const period = briefPeriod(job("b", "coach_brief", "sent", at(27, 6)));

  it("covers the brief the card shows on its first paint, and only that", () => {
    assert.equal(decideToday(S.brief).coveredBrief, period);
    for (const [name, first] of all) {
      if (name === "brief") continue;
      // Nothing shown on first paint: nothing is taken out of Needs you, whatever arrives later.
      assert.equal(decideToday(first).coveredBrief, null, name);
    }
  });

  it("keeps the covered brief whatever the state does after first paint", () => {
    // `useTodaySlot` keeps the first render's decision (useState) and hands Needs you its
    // covered brief at every render. What the card shows at a later render differs (the old,
    // per-render answer moved Needs you's rows after paint); the decision does not.
    const afterBrief = [S.brief, S.off, S.failed, S.loading, S.empty, laterBrief];
    const decision = decideToday(afterBrief[0]!);
    const shownNow = afterBrief.map((s) =>
      todaySlotView(decision.presence, s) === "card" && s.status === "known" && s.brief
        ? briefPeriod(s.brief.job)
        : null,
    );
    assert.deepEqual(shownNow, [period, null, null, null, null, period]);
    assert.equal(decision.coveredBrief, period);
    // From any first state: the decision is a function of the first state alone.
    for (const [name, first] of all) {
      const once = decideToday(first);
      for (const [, later] of all) {
        // The view moves inside the kept presence; painted stays painted, absent stays absent.
        assert.equal(
          todaySlotView(once.presence, later) === "none",
          todaySlotView(once.presence, first) === "none",
          name,
        );
      }
      assert.deepEqual(decideToday(first), once, name);
    }
  });

  it("never hides from both places a brief the card did not show on first paint", () => {
    // Loading at first paint, the brief arrives later: the card shows it AND Needs you keeps it
    // for this visit (listed twice is allowed; hidden twice is not).
    const fromLoading = decideToday(S.loading);
    assert.equal(todaySlotView(fromLoading.presence, laterBrief), "card");
    assert.equal(fromLoading.coveredBrief, null);
    // AI unknown at first paint: no card, nothing covered.
    assert.equal(decideToday(S.deciding).coveredBrief, null);
    assert.equal(todaySlotView(decideToday(S.deciding).presence, S.brief), "none");
  });
});
