import assert from "node:assert/strict";
import { test } from "node:test";

import type { EffectiveSettingEntry, SettingFormMeta, SettingsScopeOption } from "@academorix/api";

import { inheritanceOf, nodeNameOf, SAID_BY_LINE } from "./inheritance.ts";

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

test("at the academy a key a branch may hold says a branch can have its own", () => {
  assert.deepEqual(inheritanceOf(free, branchKey, "tenant"), {
    id: "academyMayDiffer",
    action: null,
  });
  assert.equal(inheritanceOf(free, academyKey, "tenant"), null);
});

test("at a branch an inherited value offers Set own value", () => {
  assert.deepEqual(inheritanceOf(free, branchKey, "node"), { id: "inherited", action: "setOwn" });
});

test("at a branch a stored value offers Use the academy's", () => {
  assert.deepEqual(inheritanceOf({ ...free, overridden: true }, branchKey, "node"), {
    id: "own",
    action: "useInherited",
  });
});

test("a value being drafted at the branch already reads as its own (Use the academy's drops it)", () => {
  assert.deepEqual(inheritanceOf(free, branchKey, "node", true), {
    id: "own",
    action: "useInherited",
  });
});

test("a locked or read-only value says where it lives and offers no action", () => {
  const locked: Entry = { ...free, locked: { scope: "tenant", ref: null } };
  assert.deepEqual(inheritanceOf(locked, branchKey, "node"), { id: "inherited", action: null });
  assert.deepEqual(
    inheritanceOf({ ...free, editable: false, overridden: true }, branchKey, "node"),
    {
      id: "own",
      action: null,
    },
  );
});

test("secrets, custom pages and the member's own scope say nothing", () => {
  assert.equal(inheritanceOf(free, { ...branchKey, sensitivity: "secret" }, "node"), null);
  assert.equal(inheritanceOf(free, { ...branchKey, customPage: "arrange" }, "node"), null);
  assert.equal(
    inheritanceOf(free, { ...branchKey, scopes: ["tenant", "node", "user"] }, "user"),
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
