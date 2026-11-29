import assert from "node:assert/strict";
import { test } from "node:test";

import { FORM_ERROR, type FieldDef } from "@academorix/forms";

import {
  bindingProblems,
  errorOn,
  errorPathsInOrder,
  firstFailingStep,
  idsValue,
  idValue,
  isOptional,
  joinDayTime,
  moneyShown,
  moneyStored,
  optionsOf,
  spansFull,
  splitDayTime,
  splitServerErrors,
  stepIndexOf,
  stepStatuses,
  wasCancelled,
  widgetOf,
} from "../schema-form-model.ts";

const f = (def: Record<string, unknown>) => def as unknown as FieldDef<any>;

test("every field kind of the package maps to a part", () => {
  const kinds: [string, string][] = [
    ["text", "text"],
    ["email", "email"],
    ["phone", "phone"],
    ["textarea", "textarea"],
    ["number", "number"],
    ["money", "money"],
    ["date", "day"],
    ["datetime", "daytime"],
    ["select", "enum"],
    ["multiselect", "enumMulti"],
    ["switch", "switch"],
    ["file-ref", "file"],
    ["scope", "scope"],
  ];
  for (const [kind, widget] of kinds) assert.equal(widgetOf({ kind } as never), widget, kind);
});

test("a binding turns a field into the record, team, time or scope part", () => {
  assert.equal(widgetOf({ kind: "text" }, { as: "time" }), "clock");
  assert.equal(widgetOf({ kind: "select" }, { as: "entity", options: [] }), "entity");
  assert.equal(widgetOf({ kind: "multiselect" }, { as: "entity", options: [] }), "entityMulti");
  assert.equal(widgetOf({ kind: "select" }, { as: "team", teams: [] }), "team");
  assert.equal(widgetOf({ kind: "multiselect" }, { as: "team", teams: [] }), "teamMulti");
  assert.equal(widgetOf({ kind: "scope" }, { as: "scope", multiple: true }), "scopeMulti");
  assert.equal(widgetOf({ kind: "scope" }, { as: "scope" }), "scope");
});

test("a binding that does not fit the kind is ignored", () => {
  assert.equal(widgetOf({ kind: "number" }, { as: "time" }), "number");
  assert.equal(widgetOf({ kind: "text" }, { as: "team", teams: [] }), "text");
  assert.equal(widgetOf({ kind: "switch" }, { as: "entity", options: [] }), "switch");
});

test("which fields take the whole row", () => {
  assert.equal(spansFull({}, "text"), false);
  assert.equal(spansFull({ wide: true }, "text"), true);
  for (const w of [
    "textarea",
    "daytime",
    "enumMulti",
    "entityMulti",
    "teamMulti",
    "scopeMulti",
  ] as const)
    assert.equal(spansFull({}, w), true, w);
});

test("optional is said in words for every kind but a switch", () => {
  assert.equal(isOptional({ kind: "text" }), true);
  assert.equal(isOptional({ kind: "text", required: true }), false);
  assert.equal(isOptional({ kind: "switch" }), false);
});

test("fixed options come from select, multiselect and scope only", () => {
  const options = [{ id: "a", label: "A" }];
  assert.deepEqual(optionsOf(f({ kind: "select", options })), options);
  assert.deepEqual(optionsOf(f({ kind: "multiselect", options })), options);
  assert.deepEqual(optionsOf(f({ kind: "scope", options })), options);
  assert.deepEqual(optionsOf(f({ kind: "scope" })), []);
  assert.deepEqual(optionsOf(f({ kind: "text" })), []);
});

test("wiring mistakes are named", () => {
  const fields = [
    f({ name: "when", kind: "number" }),
    f({ name: "owner", kind: "text" }),
    f({ name: "logo", kind: "file-ref" }),
    f({ name: "squad", kind: "select", options: [] }),
  ];
  const problems = bindingProblems(fields, {
    when: { as: "time" },
    owner: { as: "entity", options: [] },
    ghost: { as: "time" },
    squad: { as: "entity" },
  });
  assert.equal(problems.length, 5);
  assert.ok(problems.some((p) => p.includes("ghost")));
  assert.ok(problems.some((p) => p.includes("logo")));
  assert.deepEqual(bindingProblems([f({ name: "ok", kind: "text" })], { ok: { as: "time" } }), []);
});

test("values are read as what the part expects", () => {
  assert.equal(idValue("x"), "x");
  assert.equal(idValue(""), null);
  assert.equal(idValue(4), null);
  assert.deepEqual(idsValue(["a", 3, "b"]), ["a", "b"]);
  assert.deepEqual(idsValue(null), []);
});

test("money is integer minor units both ways", () => {
  assert.equal(moneyShown(125000, "AED"), 1250);
  assert.equal(moneyShown(null, "AED"), Number.NaN);
  assert.equal(moneyStored(1250, "AED"), 125000);
  assert.equal(moneyStored(12.5, "AED"), 1250);
  assert.equal(moneyStored(Number.NaN, "AED"), null);
  assert.ok(Number.isInteger(moneyStored(19.99, "AED")));
  assert.equal(moneyStored(19.99, "AED"), 1999);
  assert.equal(Object.is(moneyStored(0, "AED"), -0), false);
});

test("a day and a time share one stored string and lose nothing", () => {
  assert.deepEqual(splitDayTime("2026-11-19T18:30"), { day: "2026-11-19", time: "18:30" });
  assert.deepEqual(splitDayTime("2026-11-19T18:30:00+04:00"), { day: "2026-11-19", time: "18:30" });
  assert.deepEqual(splitDayTime(null), { day: "", time: "" });
  assert.equal(joinDayTime("2026-11-19", "18:30"), "2026-11-19T18:30");
  assert.equal(joinDayTime("2026-11-19", ""), "2026-11-19");
  assert.equal(joinDayTime("", "18:30"), "T18:30");
  assert.equal(joinDayTime("", ""), null);
  assert.deepEqual(splitDayTime(joinDayTime("", "18:30")), { day: "", time: "18:30" });
});

test("step statuses: current in progress, finished completed, the rest not started", () => {
  assert.deepEqual(stepStatuses(4, 2, new Set([0, 1, 3])), [
    "completed",
    "completed",
    "in-progress",
    "completed",
  ]);
  assert.deepEqual(stepStatuses(2, 0, new Set()), ["in-progress", "not-started"]);
});

const steps = [
  { id: "who", fields: ["name", "guardians"] },
  { id: "when", fields: ["starts"] },
];

test("an error path belongs to the step that owns its root field", () => {
  assert.equal(stepIndexOf(steps, "name"), 0);
  assert.equal(stepIndexOf(steps, "guardians.0.email"), 0);
  assert.equal(stepIndexOf(steps, "starts"), 1);
  assert.equal(stepIndexOf(steps, "nope"), -1);
  assert.equal(stepIndexOf(steps, FORM_ERROR), -1);
});

test("the earliest failing step is where the person is sent", () => {
  assert.equal(firstFailingStep(steps, { starts: "x", "guardians.1.email": "y" }), 0);
  assert.equal(firstFailingStep(steps, { starts: "x" }), 1);
  assert.equal(firstFailingStep(steps, { [FORM_ERROR]: "x" }), -1);
  assert.equal(firstFailingStep([], { name: "x" }), -1);
});

test("focus goes to the first error in field order, never the form-level one", () => {
  assert.deepEqual(
    errorPathsInOrder(
      { starts: "a", [FORM_ERROR]: "z", "guardians.0.email": "b", name: "c", other: "d" },
      ["name", "guardians", "starts"],
    ),
    ["name", "guardians.0.email", "starts", "other"],
  );
});

test("a server answer splits into field errors and a form-level remainder", () => {
  assert.deepEqual(splitServerErrors({ name: "Taken", [FORM_ERROR]: "More" }), {
    fields: { name: "Taken" },
    hasForm: true,
  });
  assert.deepEqual(splitServerErrors({ name: "Taken" }), {
    fields: { name: "Taken" },
    hasForm: false,
  });
  assert.deepEqual(splitServerErrors({}), { fields: {}, hasForm: false });
});

test("a cancelled confirm is not a failure", () => {
  assert.equal(wasCancelled({ code: "cancelled" }), true);
  assert.equal(wasCancelled({ statusCode: "cancelled" }), true);
  assert.equal(wasCancelled({ code: "aborted" }), false);
  assert.equal(wasCancelled(null), false);
});

test("a field shows its own error, else the first one under it", () => {
  assert.equal(errorOn({ name: "a", "name.x": "b" }, "name"), "a");
  assert.equal(errorOn({ "guardians.0.email": "b" }, "guardians"), "b");
  assert.equal(errorOn({ other: "c" }, "guardians"), undefined);
  assert.equal(errorOn({ names: "c" }, "name"), undefined);
});
