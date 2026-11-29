import assert from "node:assert/strict";
import { test } from "node:test";

import type { MatchEvent } from "@academorix/api";

import {
  buildTap,
  kickoffPeriod,
  quickActions,
  teamSheet,
  visibleEvents,
  visibleInjuries,
} from "../match-panel-model.ts";

const ev = (over: Partial<MatchEvent>): MatchEvent =>
  ({
    id: "e",
    kind: "goal",
    minute: 1,
    period: 1,
    voidedAt: null,
    ...over,
  }) as MatchEvent;

test("families never see injury flags or notes", () => {
  const events = [
    ev({ id: "a", kind: "injury_flag" }),
    ev({ id: "b", kind: "note" }),
    ev({ id: "c" }),
  ];
  assert.deepEqual(
    visibleEvents(events, "family").map((e) => e.id),
    ["c"],
  );
  assert.equal(visibleEvents(events, "staff").length, 3);
  assert.deepEqual(
    visibleInjuries({
      role: "family",
      injuries: [{ athleteId: "a", name: null, minute: 1, period: 1 }],
    }),
    [],
  );
});

test("voided taps are left out, newest first", () => {
  const out = visibleEvents(
    [ev({ id: "a", minute: 5 }), ev({ id: "b", minute: 9 }), ev({ id: "x", voidedAt: "t" })],
    "staff",
  );
  assert.deepEqual(
    out.map((e) => e.id),
    ["b", "a"],
  );
});

test("team sheet counts our goals and lists the pitch first", () => {
  const rows = teamSheet({
    goals: [
      { side: "ours", minute: 1, period: 1, athleteId: "p2", name: null },
      { side: "theirs", minute: 2, period: 1, athleteId: null, name: null },
    ],
    fairMinutes: {
      target: 20,
      met: 0,
      behind: [],
      suggestion: null,
      rows: [
        {
          athleteId: "p1",
          name: "A",
          minutes: 3,
          target: 20,
          short: 17,
          atRisk: false,
          onPitch: false,
        },
        {
          athleteId: "p2",
          name: "B",
          minutes: 9,
          target: 20,
          short: 11,
          atRisk: false,
          onPitch: true,
        },
      ],
    },
  });
  assert.deepEqual(
    rows.map((r) => [r.athleteId, r.goals]),
    [
      ["p2", 1],
      ["p1", 0],
    ],
  );
});

test("quick actions follow the phase", () => {
  assert.deepEqual(quickActions("not_started"), ["kickoff"]);
  assert.deepEqual(quickActions("full_time"), []);
  assert.equal(kickoffPeriod("break", 1), 2);
  assert.equal(kickoffPeriod("not_started", 0), 1);
});

test("a tap carries ids only", () => {
  const tap = buildTap(
    "goal_player",
    { clientEventId: "c", minute: 4, period: 1, onPitch: ["p1"] },
    "p1",
  );
  assert.equal(tap.kind, "goal");
  assert.equal(tap.athleteId, "p1");
  assert.equal(tap.side, "ours");
});
