import assert from "node:assert/strict";
import { test } from "node:test";

import type { SettingsScopeOption } from "@academorix/api";

import { frameworkEditedOf, frameworkSelectorFor } from "./scope-follow.ts";

/* ACA-2645: a framework page edits the header's scope as the settings service offers it. */

const options: Pick<SettingsScopeOption, "kind" | "selector" | "path">[] = [
  { kind: "tenant", selector: "tenant", path: null },
  { kind: "node", selector: "node:scp_marina", path: "root.marina" },
  { kind: "node", selector: "node:scp_u12", path: "root.marina.u12" },
  { kind: "user", selector: "user", path: null },
];

test("All (no active path) edits the academy", () => {
  assert.equal(frameworkSelectorFor(options, null), "tenant");
});

test("an active branch or team edits that node", () => {
  assert.equal(frameworkSelectorFor(options, "root.marina"), "node:scp_marina");
  assert.equal(frameworkSelectorFor(options, "root.marina.u12"), "node:scp_u12");
});

test("a node the page holds no keys for edits the nearest offered node above it", () => {
  const branchOnly = options.filter((o) => o.selector !== "node:scp_u12");
  assert.equal(frameworkSelectorFor(branchOnly, "root.marina.u12"), "node:scp_marina");
});

test("a node outside the offered ones (another branch) falls back to the academy, never Me", () => {
  assert.equal(frameworkSelectorFor(options, "root.jumeirah"), "tenant");
  assert.equal(frameworkSelectorFor(options, "root.marina2"), "tenant");
  const noAcademy = options.filter((o) => o.kind !== "tenant");
  assert.equal(frameworkSelectorFor(noAcademy, "root.jumeirah"), null);
});

test("the scope line reads what the selector edits: the academy, or the offered node and its peers", () => {
  const named: Pick<SettingsScopeOption, "kind" | "selector" | "path" | "name" | "type">[] = [
    { kind: "tenant", selector: "tenant", path: null, name: null, type: null },
    {
      kind: "node",
      selector: "node:scp_marina",
      path: "root.marina",
      name: "Marina",
      type: "branch",
    },
    {
      kind: "node",
      selector: "node:scp_dt",
      path: "root.downtown",
      name: "Downtown",
      type: "branch",
    },
    { kind: "node", selector: "node:scp_u12", path: "root.marina.u12", name: "U12", type: "team" },
    { kind: "user", selector: "user", path: null, name: null, type: null },
  ];
  assert.deepEqual(frameworkEditedOf("tenant", named), { kind: "academy" });
  assert.deepEqual(frameworkEditedOf("node:scp_marina", named), {
    kind: "node",
    name: "Marina",
    path: "root.marina",
    type: "branch",
    peers: ["root.marina", "root.downtown"],
  });
  assert.equal(frameworkEditedOf("user", named), null);
  assert.equal(frameworkEditedOf(null, named), null);
  assert.equal(frameworkEditedOf("node:scp_gone", named), null);
});
