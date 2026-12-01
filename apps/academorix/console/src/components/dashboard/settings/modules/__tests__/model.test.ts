import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  filterModuleRows,
  keyMatches,
  MODULE_SETTINGS_ITEMS,
  moduleFromParam,
  moduleLauncherActions,
  moduleRows,
  moduleSettingKeys,
  moduleState,
} from "../model.ts";

describe("K3 module settings (ACA-1202)", () => {
  it("matches a prefix and an exact key, never a longer key for an exact entry", () => {
    assert.equal(keyMatches("community.preModeration", ["community."]), true);
    assert.equal(keyMatches("reporting.currency", ["reporting.currency"]), true);
    assert.equal(keyMatches("reporting.currencyX", ["reporting.currency"]), false);
    assert.equal(keyMatches("communityX.a", ["community."]), false);
  });

  it("picks a module's framework keys in the order given", () => {
    const all = [
      "attendance.lateAfterMinutes",
      "community.blockedWords",
      "attendance.defaultStatus",
    ];
    assert.deepEqual(moduleSettingKeys("attendance", all), [
      "attendance.lateAfterMinutes",
      "attendance.defaultStatus",
    ]);
    assert.deepEqual(moduleSettingKeys("regions", all), []);
  });

  it("tells on, not in the plan and off apart", () => {
    assert.equal(moduleState("community", true, ["community"]), "on");
    assert.equal(moduleState("community", false, ["athletes"]), "notInPlan");
    assert.equal(moduleState("community", false, ["community"]), "off");
    assert.equal(moduleState("community", false, null), "off");
  });

  it("lists modules that are on first, then by name", () => {
    const rows = moduleRows(
      ["c", "a", "b"] as const,
      (k) => ({ a: "Alpha", b: "Beta", c: "Gamma" })[k],
      (k) => (k === "c" ? "on" : "off"),
      "en",
    );
    assert.deepEqual(
      rows.map((r) => r.key),
      ["c", "a", "b"],
    );
    assert.deepEqual(
      filterModuleRows(rows, " be ").map((r) => r.key),
      ["b"],
    );
    assert.equal(filterModuleRows(rows, "").length, 3);
  });

  it("reads a module from the address only when it is one", () => {
    assert.equal(moduleFromParam("a", ["a", "b"]), "a");
    assert.equal(moduleFromParam("x", ["a", "b"]), null);
    assert.equal(moduleFromParam(undefined, ["a"]), null);
  });

  it("offers a module's pages and create actions the person may open", () => {
    const items = [
      { id: "athletes", href: "/people/athletes", create: { href: "/people/athletes/new" } },
      { id: "teams", href: "/teams" },
      { id: "staff", href: "/people/staff", create: { href: "/people/staff/new" } },
    ];
    const moduleOf = (p: string) =>
      p.startsWith("/people/athletes") ? "athletes" : p.startsWith("/teams") ? "teams" : "staff";
    const acts = moduleLauncherActions("athletes", items, moduleOf, (p) => !p.endsWith("/new"));
    assert.deepEqual(
      acts.map((a) => [a.kind, a.href]),
      [["open", "/people/athletes"]],
    );
    const all = moduleLauncherActions("athletes", items, moduleOf, () => true);
    assert.deepEqual(
      all.map((a) => a.kind),
      ["open", "create"],
    );
  });

  it("names only real settings sections", () => {
    const registry = readFileSync(new URL("../../registry.ts", import.meta.url), "utf8");
    const ids = new Set([...registry.matchAll(/^\s{4}id: "([^"]+)",$/gm)].map((m) => m[1]));
    for (const [module, list] of Object.entries(MODULE_SETTINGS_ITEMS))
      for (const id of list ?? []) assert.ok(ids.has(id), `${module}: ${id} is not a registry id`);
  });
});
