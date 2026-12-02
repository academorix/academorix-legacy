import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  bulkCheckIn,
  checkInCost,
  credentialCounts,
  filterSessions,
  foldText,
  foundCount,
  matchesPerson,
  pickupNeedsAttention,
  pickupResultKind,
  pickupStance,
  rowPlan,
  waitingForPickup,
} from "../desk-board-model";

type Session = Parameters<typeof filterSessions>[0][number];
const row = (name: string, state: string, pickup = 1) =>
  ({
    athleteId: `a-${name}`,
    name,
    state,
    pickupList: Array.from({ length: pickup }, (_, i) => ({ authorisationId: `p${i}` })),
  }) as never;
const session = (title: string, teamName: string, ...arrivals: unknown[]): Session =>
  ({ title, teamName, arrivals }) as unknown as Session;

describe("matchesPerson", () => {
  it("ignores case, accents and extra spaces", () => {
    assert.equal(foldText("  Zoë   Al-Nuaimi "), "zoe al-nuaimi");
    assert.equal(matchesPerson("Zoë Al-Nuaimi", "ZOE al nu"), true);
    assert.equal(matchesPerson("Zoë Al-Nuaimi", "zoe khan"), false);
    assert.equal(matchesPerson("Zoë Al-Nuaimi", "zoe nuaimi"), true);
  });
  it("matches everything for an empty query", () => {
    assert.equal(matchesPerson("Anyone", "   "), true);
  });
});

describe("filterSessions", () => {
  const a = session(
    "U10 training",
    "Falcons",
    row("Omar Saleh", "expected"),
    row("Lina K", "done"),
  );
  const b = session("U12 match", "Hawks", row("Omar Haddad", "arrived"));
  it("returns the same sessions for an empty query", () => {
    const all = [a, b];
    assert.equal(filterSessions(all, ""), all);
  });
  it("keeps only matching athletes and drops empty sessions", () => {
    const out = filterSessions([a, b], "omar");
    assert.equal(out.length, 2);
    assert.equal(foundCount(out), 2);
    assert.equal(filterSessions([a, b], "lina").length, 1);
    assert.equal(filterSessions([a, b], "nobody").length, 0);
  });
  it("keeps a whole session when its title or team matches", () => {
    const out = filterSessions([a, b], "falcons");
    assert.equal(out.length, 1);
    assert.equal(out[0]!.arrivals.length, 2);
  });
});

describe("rowPlan", () => {
  it("offers arrived and check-in to an expected athlete", () => {
    assert.deepEqual(rowPlan({ state: "expected" }, true), {
      markArrived: true,
      checkIn: true,
      pickup: false,
    });
  });
  it("offers check-in and pickup once arrived, only pickup after", () => {
    assert.deepEqual(rowPlan({ state: "arrived" }, true), {
      markArrived: false,
      checkIn: true,
      pickup: true,
    });
    assert.deepEqual(rowPlan({ state: "checked_in" }, true), {
      markArrived: false,
      checkIn: false,
      pickup: true,
    });
  });
  it("offers nothing without the right, and no pickup once collected or not coming", () => {
    assert.deepEqual(rowPlan({ state: "arrived" }, false), {
      markArrived: false,
      checkIn: false,
      pickup: false,
    });
    assert.equal(rowPlan({ state: "picked_up" }, true).pickup, false);
    assert.equal(rowPlan({ state: "not_coming" }, true).pickup, false);
  });
});

describe("bulkCheckIn and its cost", () => {
  it("takes the arrived first, otherwise the expected", () => {
    const mixed = [row("A", "arrived"), row("B", "expected"), row("C", "arrived")];
    assert.deepEqual(bulkCheckIn(mixed), { basis: "arrived", ids: ["a-A", "a-C"] });
    assert.deepEqual(bulkCheckIn([row("B", "expected"), row("D", "not_coming")]), {
      basis: "expected",
      ids: ["a-B"],
    });
    assert.deepEqual(bulkCheckIn([row("D", "not_coming")]).ids, []);
  });
  it("asks in place only for a group", () => {
    assert.equal(checkInCost(1), "free");
    assert.equal(checkInCost(0), "free");
    assert.equal(checkInCost(2), "people");
  });
});

describe("pickupStance", () => {
  it("is not a pickup before arrival or after collection", () => {
    assert.equal(pickupStance(row("A", "expected") as never), "not_here");
    assert.equal(pickupStance(row("A", "picked_up") as never), "not_here");
  });
  it("flags a finished session and an empty collector list", () => {
    assert.equal(pickupStance(row("A", "done") as never), "waiting");
    assert.equal(pickupStance(row("A", "in_session", 0) as never), "no_collectors");
    assert.equal(pickupStance(row("A", "checked_in") as never), "ready");
    assert.equal(pickupNeedsAttention("waiting"), true);
    assert.equal(pickupNeedsAttention("no_collectors"), true);
    assert.equal(pickupNeedsAttention("ready"), false);
  });
  it("counts those waiting", () => {
    assert.equal(waitingForPickup([row("A", "done"), row("B", "checked_in")] as never), 1);
  });
});

describe("pickupResultKind", () => {
  it("makes a blocked pickup a danger result, never quiet", () => {
    assert.deepEqual(pickupResultKind({ outcome: "blocked", alerted: true }), {
      kind: "danger",
      alerted: true,
    });
    assert.equal(pickupResultKind({ outcome: "released", alerted: false }).kind, "success");
  });
});

describe("credentialCounts", () => {
  it("counts by status", () => {
    const c = credentialCounts([
      { status: "active" },
      { status: "active" },
      { status: "lost" },
      { status: "revoked" },
      { status: "issued" },
    ]);
    assert.deepEqual(c, { active: 2, issued: 1, lost: 1, total: 5 });
  });
});
