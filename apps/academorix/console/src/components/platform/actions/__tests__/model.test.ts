import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  audienceOf,
  confirmationFor,
  holdFraction,
  HOLD_MS,
  nextState,
  placeActions,
  spotsOf,
  surfaceFor,
  typedNameMatches,
  type ActionDef,
} from "../model.action.ts";

const def = (
  over: Partial<ActionDef<{ id: string; on?: boolean }>>,
): ActionDef<{ id: string; on?: boolean }> => ({
  id: "x",
  label: "X",
  needs: "many",
  cost: "free",
  run: () => undefined,
  ...over,
});

describe("spots", () => {
  it("defaults by need and never exceeds what the need allows", () => {
    assert.deepEqual(spotsOf({ needs: "nothing" }), ["page"]);
    assert.deepEqual(spotsOf({ needs: "one" }), ["row", "record"]);
    assert.deepEqual(spotsOf({ needs: "many" }), ["row", "bulk"]);
    assert.deepEqual(spotsOf({ needs: "nothing", spots: ["page", "view", "bulk", "row"] }), [
      "page",
      "view",
    ]);
    assert.deepEqual(spotsOf({ needs: "many", spots: ["record", "row", "bulk"] }), [
      "row",
      "bulk",
      "record",
    ]);
  });
});

describe("placement", () => {
  const rec = { id: "a" };
  it("puts page actions on the page and records actions on rows, by count", () => {
    const defs = [def({ id: "add", needs: "nothing" }), def({ id: "open", needs: "one" })];
    assert.deepEqual(
      placeActions(defs, "page").map((p) => p.id),
      ["add"],
    );
    assert.deepEqual(
      placeActions(defs, "row", [rec]).map((p) => p.id),
      ["open"],
    );
    assert.deepEqual(
      placeActions(defs, "row", [rec, { id: "b" }]).map((p) => p.id),
      [],
    );
    assert.deepEqual(
      placeActions(defs, "bulk", [rec]).map((p) => p.id),
      [],
    );
  });
  it("bulk needs at least one record; a many action reaches row and bulk", () => {
    const defs = [def({ id: "msg" })];
    assert.deepEqual(
      placeActions(defs, "bulk", []).map((p) => p.id),
      [],
    );
    assert.deepEqual(
      placeActions(defs, "bulk", [rec, { id: "b" }]).map((p) => p.id),
      ["msg"],
    );
    assert.deepEqual(
      placeActions(defs, "row", [rec]).map((p) => p.id),
      ["msg"],
    );
  });
  it("hides what the role matrix refuses and what does not apply to the row (bulk ignores applies)", () => {
    const defs = [
      def({ id: "no", allowed: false }),
      def({ id: "ok", appliesTo: (r) => r.on === true }),
    ];
    assert.deepEqual(
      placeActions(defs, "row", [{ id: "a", on: false }]).map((p) => p.id),
      [],
    );
    assert.deepEqual(
      placeActions(defs, "row", [{ id: "a", on: true }]).map((p) => p.id),
      ["ok"],
    );
    assert.deepEqual(
      placeActions(defs, "bulk", [{ id: "a", on: false }]).map((p) => p.id),
      ["ok"],
    );
  });
  it("puts danger last and keeps declaration order in each group", () => {
    const defs = [
      def({ id: "del", cost: "irreversible" }),
      def({ id: "a" }),
      def({ id: "b", tone: "danger" }),
      def({ id: "c" }),
    ];
    assert.deepEqual(
      placeActions(defs, "bulk", [{ id: "1" }]).map((p) => p.id),
      ["a", "c", "del", "b"],
    );
  });
  it("keeps a not-now action visible with its reason", () => {
    const defs = [def({ id: "n", notNow: (r) => (r.length > 1 ? "Pick one" : null) })];
    const [p] = placeActions(defs, "bulk", [{ id: "1" }, { id: "2" }]);
    assert.equal(p!.notNow, "Pick one");
    assert.equal(placeActions(defs, "bulk", [{ id: "1" }])[0]!.notNow, null);
  });
});

describe("confirmation by cost", () => {
  it("maps each cost to its confirmation", () => {
    assert.equal(confirmationFor({ cost: "free" }), "none");
    assert.equal(confirmationFor({ cost: "reversible" }), "none");
    assert.equal(confirmationFor({ cost: "people" }), "dialog");
    assert.equal(confirmationFor({ cost: "money" }), "money");
    assert.equal(confirmationFor({ cost: "irreversible" }), "hold");
  });
  it("adds the existing dialog on top of a cheap cost, never below a stronger one", () => {
    const confirm = () => ({ title: "t", body: "b", confirmLabel: "c" });
    assert.equal(confirmationFor({ cost: "free", confirm }), "dialog");
    assert.equal(confirmationFor({ cost: "people", confirm }), "dialog");
    assert.equal(confirmationFor({ cost: "money", confirm }), "money");
    assert.equal(confirmationFor({ cost: "irreversible", confirm }), "hold");
  });
  it("a form that collects is its own confirmation below money", () => {
    const confirm = () => ({ title: "t", body: "b", confirmLabel: "c" });
    assert.equal(confirmationFor({ cost: "reversible", confirm, collects: true }), "none");
    assert.equal(confirmationFor({ cost: "money", collects: true }), "money");
  });
  it("in place falls back to a dialog where there is no control to turn", () => {
    assert.equal(surfaceFor("in-place", "button"), "in-place");
    assert.equal(surfaceFor("in-place", "menu"), "dialog");
    assert.equal(surfaceFor("hold", "menu"), "hold");
  });
  it("reaches as many people as it says, else the records", () => {
    assert.equal(audienceOf(def({}), [{ id: "1" }, { id: "2" }]), 2);
    assert.equal(audienceOf(def({ audience: () => 7 }), [{ id: "1" }]), 7);
  });
});

describe("type the name, then hold", () => {
  it("forgives case, spacing and form but never an empty name", () => {
    assert.equal(typedNameMatches("  adam   SALEH ", "Adam Saleh"), true);
    assert.equal(typedNameMatches("Adam", "Adam Saleh"), false);
    assert.equal(typedNameMatches("", ""), false);
    assert.equal(typedNameMatches("é", "é"), true);
  });
  it("fills the hold from 0 to 1", () => {
    assert.equal(holdFraction(-5), 0);
    assert.equal(holdFraction(HOLD_MS / 2), 0.5);
    assert.equal(holdFraction(HOLD_MS * 3), 1);
  });
});

describe("the six states", () => {
  it("runs ready, working, long, done, back to ready", () => {
    let s = nextState("ready", "start");
    assert.equal(s, "working");
    s = nextState(s, "slow");
    assert.equal(s, "long");
    s = nextState(s, "succeed");
    assert.equal(s, "done");
    assert.equal(nextState(s, "reset"), "ready");
  });
  it("fails from working or long, and may start again", () => {
    assert.equal(nextState("working", "fail"), "failed");
    assert.equal(nextState("long", "fail"), "failed");
    assert.equal(nextState("failed", "start"), "working");
  });
  it("ignores events that do not apply", () => {
    assert.equal(nextState("working", "start"), "working");
    assert.equal(nextState("ready", "succeed"), "ready");
    assert.equal(nextState("notNow", "start"), "notNow");
    assert.equal(nextState("ready", "block"), "notNow");
    assert.equal(nextState("notNow", "unblock"), "ready");
    assert.equal(nextState("working", "block"), "working");
  });
});
