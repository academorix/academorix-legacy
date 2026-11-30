import assert from "node:assert/strict";
import { test } from "node:test";

import { VISIT_EXCEPTION_KINDS, type VisitException } from "@academorix/oversight-api";

import {
  decideWayOf,
  inboxQuery,
  inboxViewOf,
  kindTone,
  measureStage,
  reasonRequired,
  rowDecision,
} from "../visit-exceptions.function.ts";

const row = (over: Partial<VisitException> = {}): VisitException =>
  ({
    id: "exc_1",
    kind: "attempted_visit",
    inspectionId: "v1",
    state: "open",
    counted: true,
    canDecide: true,
    ...over,
  }) as VisitException;

test("an address names a view; an unknown state is the open ones and an unknown kind is every kind", () => {
  assert.deepEqual(inboxViewOf({ state: null, kind: null }), { state: "open", kind: null });
  assert.deepEqual(inboxViewOf({ state: "decided", kind: "conflict" }), {
    state: "decided",
    kind: "conflict",
  });
  assert.deepEqual(inboxViewOf({ state: "nope", kind: "nope" }), { state: "open", kind: null });
});

test("the query of a view carries only what narrows it", () => {
  assert.deepEqual(inboxQuery({ state: "open", kind: null }), { state: "open" });
  assert.deepEqual(inboxQuery({ state: "all", kind: null }), {});
  assert.deepEqual(inboxQuery({ state: "decided", kind: "entry_refused" }), {
    state: "decided",
    kind: "entry_refused",
  });
});

test("three calls decide the nine kinds, each as the contract says", () => {
  assert.deepEqual(decideWayOf("place_proposal"), {
    call: "place",
    decisions: ["accept", "reject"],
  });
  assert.deepEqual(decideWayOf("start_approval"), { call: "start" });
  assert.deepEqual(decideWayOf("appears_permanently_closed"), {
    call: "exception",
    decisions: ["confirm", "dismiss"],
  });
  assert.deepEqual(decideWayOf("incident_measure"), {
    call: "exception",
    decisions: ["confirm", "lift"],
  });
  for (const kind of [
    "attempted_visit",
    "entry_refused",
    "cannot_make",
    "conflict",
    "help_requested",
  ] as const)
    assert.deepEqual(decideWayOf(kind), { call: "exception", decisions: ["acknowledge"] });
  assert.equal(VISIT_EXCEPTION_KINDS.length, 9);
  for (const kind of VISIT_EXCEPTION_KINDS) assert.ok(decideWayOf(kind));
});

test("an approval, an accepted place, a dismissed closure and a lifted measure need a reason typed; the others take one if written", () => {
  for (const kind of VISIT_EXCEPTION_KINDS)
    assert.equal(reasonRequired(kind), kind === "start_approval");
  assert.equal(reasonRequired("place_proposal", "accept"), true);
  assert.equal(reasonRequired("place_proposal", "reject"), false);
  assert.equal(reasonRequired("appears_permanently_closed", "dismiss"), true);
  assert.equal(reasonRequired("appears_permanently_closed", "confirm"), false);
  assert.equal(reasonRequired("incident_measure", "lift"), true);
  assert.equal(reasonRequired("incident_measure", "confirm"), false);
  assert.equal(reasonRequired("incident_measure", null), false);
});

test("a row offers a decision only while it is open and the server says the caller may decide it", () => {
  assert.ok(rowDecision(row()));
  assert.equal(rowDecision(row({ canDecide: false })), null);
  assert.equal(rowDecision(row({ state: "decided" })), null);
});

test("an immediate measure waits for a first and then a second confirmation", () => {
  assert.equal(measureStage(row({ kind: "incident_measure" })), "first");
  assert.equal(
    measureStage(
      row({ kind: "incident_measure", detail: { measureEndsAt: "2026-11-18T09:00:00Z" } }),
    ),
    "second",
  );
  assert.equal(measureStage(row({ kind: "incident_measure", state: "decided" })), null);
  assert.equal(measureStage(row()), null);
});

test("what is urgent is danger, what needs the office's hand is a warning", () => {
  assert.equal(kindTone("help_requested"), "danger");
  assert.equal(kindTone("incident_measure"), "danger");
  assert.equal(kindTone("start_approval"), "warning");
  assert.equal(kindTone("conflict"), "default");
});
