import assert from "node:assert/strict";
import { test } from "node:test";

import type { SettingsScopeOption } from "@academorix/api";

import { frameworkEditedOf, frameworkSelectorFor } from "./framework/scope-follow.ts";
import {
  scopeLineFor,
  scopeLineTargetOf,
  type EditedScope,
  type EditedTarget,
  type ScopeLineInput,
} from "./scope-line-model.ts";
import { settingsScopeFor } from "./scope-model.ts";

/*
 * ACA-2645: the scope line names the scope the page ACTUALLY edits, in the academy's own level words,
 * and says so plainly where that is not the scope the header shows. The academy is the demo's: two
 * organizations (Elite Sport, Elite Aquatics), branches under them, teams under Downtown.
 */

const orgs = [
  { id: "scp_sport", kind: "organization", name: "Elite Sport", path: "elite.sport" },
  { id: "scp_aq", kind: "organization", name: "Elite Aquatics", path: "elite.aquatics" },
];
const branches = [
  { id: "scp_dt", kind: "branch", name: "Downtown", path: "elite.sport.downtown" },
  { id: "scp_ma", kind: "branch", name: "Marina", path: "elite.sport.marina" },
  { id: "scp_ry", kind: "branch", name: "Riyadh", path: "elite.aquatics.downtown" },
];
/** A coded page's settings scopes (organizations then branches, as `scopesOf` lists them). */
const scopes = [orgs[0], branches[0], branches[1], orgs[1], branches[2]];
const u12 = { id: "scp_u12", name: "U12", path: "elite.sport.downtown.u12", type: "team" };

/** The academy's words for its levels (a renamed tree: "Campus" for a branch, "Squad" for a team). */
const LEVEL: Readonly<Record<string, string>> = {
  organization: "Organisation",
  branch: "Campus",
  team: "Squad",
};
const word = (type: string | null) => (type ? (LEVEL[type] ?? type) : "");

/** What a coded page edits for the header's scope, as the line receives it. */
function codedEdited(active: { id: string; path: string } | null): EditedScope {
  const s = settingsScopeFor(scopes, active);
  assert.ok(s, "a coded page always has a settings scope here");
  const peers = scopes.filter((x) => x.kind === s.kind).map((x) => x.path);
  return { kind: "node", name: s.name, path: s.path, level: word(s.kind), peers };
}

const base: Omit<ScopeLineInput, "header" | "edited"> = {
  academy: "Elite",
  allBranches: "All campuses",
  locale: "en",
};

test("at All in a two-organization academy a coded page edits one organization, and says so", () => {
  const line = scopeLineFor({ ...base, header: null, edited: codedEdited(null) });
  assert.deepEqual(line, {
    id: "only",
    name: "Elite Sport",
    level: "organisation",
    whole: "Elite",
  });
});

test("at All in a one-organization academy the organization covers every branch", () => {
  const edited: EditedScope = {
    kind: "node",
    name: "Elite Sport",
    path: "elite.sport",
    level: "Organisation",
    peers: ["elite.sport"],
  };
  assert.deepEqual(scopeLineFor({ ...base, header: null, edited }), {
    id: "whole",
    name: "Elite Sport",
    level: "organisation",
    all: "all campuses",
  });
});

test("at a team a coded page edits its branch, and the line names the branch", () => {
  const header = { name: u12.name, path: u12.path, level: word("team") };
  const line = scopeLineFor({ ...base, header, edited: codedEdited(u12) });
  assert.deepEqual(line, {
    id: "above",
    name: "Downtown",
    level: "campus",
    header: "U12",
    headerLevel: "squad",
  });
});

test("at a team a framework page edits the nearest offered node above it, and names that node", () => {
  const options: SettingsScopeOption[] = [
    {
      kind: "tenant",
      selector: "tenant",
      id: null,
      name: null,
      type: null,
      path: null,
      depth: 0,
      canEdit: true,
    },
    ...[...orgs, ...branches].map((n): SettingsScopeOption => ({
      kind: "node",
      selector: `node:${n.id}`,
      id: n.id,
      name: n.name,
      type: n.kind,
      path: n.path,
      depth: n.path.split(".").length - 1,
      canEdit: true,
    })),
    {
      kind: "user",
      selector: "user",
      id: null,
      name: null,
      type: null,
      path: null,
      depth: 0,
      canEdit: true,
    },
  ];
  const selector = frameworkSelectorFor(options, u12.path);
  assert.equal(selector, "node:scp_dt");
  const target = frameworkEditedOf(selector, options);
  assert.ok(target && target.kind === "node");
  const line = scopeLineFor({
    ...base,
    header: { name: u12.name, path: u12.path, level: word("team") },
    edited: { ...target, level: word(target.type) },
  });
  assert.deepEqual(line, {
    id: "above",
    name: "Downtown",
    level: "campus",
    header: "U12",
    headerLevel: "squad",
  });
  // At All the same framework page edits the academy itself: the whole academy, as it says.
  const atAll = frameworkEditedOf(frameworkSelectorFor(options, null), options);
  assert.deepEqual(atAll, { kind: "academy" });
  assert.deepEqual(scopeLineFor({ ...base, header: null, edited: { kind: "academy" } }), {
    id: "all",
    academy: "Elite",
    all: "all campuses",
  });
});

test("the node the header shows is the node edited: the academy and that node", () => {
  const marina = branches[1];
  const header = { name: marina.name, path: marina.path, level: word("branch") };
  assert.deepEqual(scopeLineFor({ ...base, header, edited: codedEdited(marina) }), {
    id: "node",
    academy: "Elite",
    name: "Marina",
    level: "campus",
  });
});

test("the academy edited while the header shows a node says the whole academy, that node included", () => {
  const marina = branches[1];
  const header = { name: marina.name, path: marina.path, level: word("branch") };
  assert.deepEqual(scopeLineFor({ ...base, header, edited: { kind: "academy" } }), {
    id: "academyAtNode",
    academy: "Elite",
    header: "Marina",
    headerLevel: "campus",
  });
});

test("a node the header's is not part of says the header's is not changed", () => {
  const header = { name: "Riyadh", path: "elite.aquatics.downtown", level: word("branch") };
  const edited: EditedScope = {
    kind: "node",
    name: "Marina",
    path: "elite.sport.marina",
    level: "Campus",
    peers: branches.map((b) => b.path),
  };
  assert.equal(scopeLineFor({ ...base, header, edited }).id, "other");
});

test("a script without case keeps its words as they are", () => {
  const line = scopeLineFor({
    academy: "النخبة",
    header: null,
    edited: { kind: "academy" },
    allBranches: "كل الفروع",
    locale: "ar",
  });
  assert.deepEqual(line, { id: "all", academy: "النخبة", all: "كل الفروع" });
});

test("the line names only what a page declares it edits (r3): no fallback to the settings scope", () => {
  const node: EditedTarget = {
    kind: "node",
    name: "Marina",
    path: "elite.sport.marina",
    type: "branch",
    peers: [],
  };
  assert.equal(scopeLineTargetOf("settings-scope"), "settings-scope");
  assert.deepEqual(scopeLineTargetOf({ kind: "academy" }), { kind: "academy" });
  assert.deepEqual(scopeLineTargetOf(node), node);
  // Academy-wide, nothing saved, not known yet, or no declaration at all: no scope line.
  assert.equal(scopeLineTargetOf("academy-wide"), null);
  assert.equal(scopeLineTargetOf("none"), null);
  assert.equal(scopeLineTargetOf(null), null);
  assert.equal(scopeLineTargetOf(undefined), null);
});
