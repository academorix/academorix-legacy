import assert from "node:assert/strict";
import { test } from "node:test";

import type { EffectiveSettingEntry, SettingFormMeta, SettingsScopeOption } from "@academorix/api";

import { childLevelOf, inheritanceOf, nodeNameOf, parentOf, SAID_BY_LINE } from "./inheritance.ts";

type Meta = Pick<SettingFormMeta, "scopes" | "sensitivity" | "customPage">;
type Entry = Pick<EffectiveSettingEntry, "overridden" | "locked" | "editable">;

/*
 * ACA-2645 (board SettingsMessages): per-field branch overrides. At the academy a key a branch may
 * hold says so; at a branch it says "From <academy>" with Set own value, or "Own value for <branch>"
 * with Use the academy's. A locked or read-only value offers nothing.
 */

const branchKey: Meta = { scopes: ["tenant", "node"], sensitivity: "public", customPage: null };
const academyKey: Meta = { scopes: ["tenant"], sensitivity: "public", customPage: null };
const free: Entry = { overridden: false, locked: null, editable: true };
/** The academy has a level below the edited scope. */
const below = { hasLowerLevel: true };

test("at the academy a key a branch may hold says a branch can have its own", () => {
  assert.deepEqual(inheritanceOf(free, branchKey, "tenant", below), {
    id: "academyMayDiffer",
    action: null,
  });
  assert.equal(inheritanceOf(free, academyKey, "tenant", below), null);
});

test("an academy with no level below it promises nothing", () => {
  assert.equal(inheritanceOf(free, branchKey, "tenant", { hasLowerLevel: false }), null);
});

test("at a branch an inherited value offers Set own value", () => {
  assert.deepEqual(inheritanceOf(free, branchKey, "node", below), {
    id: "inherited",
    action: "setOwn",
  });
});

test("at a branch a stored value offers Use the academy's", () => {
  assert.deepEqual(inheritanceOf({ ...free, overridden: true }, branchKey, "node", below), {
    id: "own",
    action: "useInherited",
  });
});

test("a value being drafted at the branch already reads as its own (Use the academy's drops it)", () => {
  assert.deepEqual(
    inheritanceOf(free, branchKey, "node", { drafting: true, hasLowerLevel: true }),
    {
      id: "own",
      action: "useInherited",
    },
  );
});

test("a locked or read-only value says where it lives and offers no action", () => {
  const locked: Entry = { ...free, locked: { scope: "tenant", ref: null } };
  assert.deepEqual(inheritanceOf(locked, branchKey, "node", below), {
    id: "inherited",
    action: null,
  });
  assert.deepEqual(
    inheritanceOf({ ...free, editable: false, overridden: true }, branchKey, "node", below),
    {
      id: "own",
      action: null,
    },
  );
});

test("secrets, custom pages and the member's own scope say nothing", () => {
  assert.equal(inheritanceOf(free, { ...branchKey, sensitivity: "secret" }, "node", below), null);
  assert.equal(inheritanceOf(free, { ...branchKey, customPage: "arrange" }, "node", below), null);
  assert.equal(
    inheritanceOf(free, { ...branchKey, scopes: ["tenant", "node", "user"] }, "user", below),
    null,
  );
});

test("the branch's name comes from the scope options; the line drops the chips it repeats", () => {
  const scopes: Pick<SettingsScopeOption, "selector" | "name">[] = [
    { selector: "tenant", name: null },
    { selector: "node:scp_marina", name: "Marina" },
  ];
  assert.equal(nodeNameOf("node:scp_marina", scopes), "Marina");
  assert.equal(nodeNameOf("node:scp_other", scopes), null);
  assert.deepEqual([...SAID_BY_LINE.own], ["different"]);
  assert.ok(SAID_BY_LINE.inherited.includes("setByAcademy"));
});

/* The demo's tree: Elite Sport > Downtown > U12, a renamed level word comes from the academy. */
const options: Pick<SettingsScopeOption, "kind" | "selector" | "name" | "type" | "path">[] = [
  { kind: "tenant", selector: "tenant", name: null, type: null, path: null },
  {
    kind: "node",
    selector: "node:scp_sport",
    name: "Elite Sport",
    type: "organization",
    path: "elite.sport",
  },
  {
    kind: "node",
    selector: "node:scp_dt",
    name: "Downtown",
    type: "branch",
    path: "elite.sport.downtown",
  },
  {
    kind: "node",
    selector: "node:scp_u12",
    name: "U12",
    type: "team",
    path: "elite.sport.downtown.u12",
  },
  { kind: "user", selector: "user", name: null, type: null, path: null },
];

test("the level below the edited scope is the academy's real one, or none", () => {
  assert.equal(childLevelOf("tenant", options), "organization");
  assert.equal(childLevelOf("node:scp_dt", options), "team");
  assert.equal(childLevelOf("node:scp_u12", options), null);
  const noNodes = options.filter((o) => o.kind !== "node");
  assert.equal(childLevelOf("tenant", noNodes), null);
});

test("a team's own value goes back to its branch; a top node's to the academy", () => {
  assert.deepEqual(parentOf("node:scp_u12", options), { kind: "node", name: "Downtown" });
  assert.deepEqual(parentOf("node:scp_sport", options), { kind: "academy" });
  // Its branch not offered: the nearest one that is (the organization).
  const noBranch = options.filter((o) => o.selector !== "node:scp_dt");
  assert.deepEqual(parentOf("node:scp_u12", noBranch), { kind: "node", name: "Elite Sport" });
  // Not offered at all, or nothing known above it: no guess.
  assert.equal(parentOf("node:scp_other", options), null);
  const noAcademy = options.filter((o) => o.kind !== "tenant");
  assert.equal(parentOf("node:scp_sport", noAcademy), null);
});
