import assert from "node:assert/strict";
import { test } from "node:test";

import { settingsScopeFor } from "./scope-model.ts";

/* ACA-2645: the settings scope is the header's active scope, never a stored choice of its own. */

const org = { id: "scp_org", kind: "organization", path: "root.elite" };
const marina = { id: "scp_marina", kind: "branch", path: "root.elite.marina" };
const jumeirah = { id: "scp_jum", kind: "branch", path: "root.elite.jumeirah" };
const aquatics = { id: "scp_aq", kind: "organization", path: "root.aquatics" };
const scopes = [org, marina, jumeirah, aquatics];

test("at All (no active node) the settings open at the academy's first organisation", () => {
  assert.equal(settingsScopeFor(scopes, null), org);
});

test("an active branch is the scope the settings read and write", () => {
  assert.equal(settingsScopeFor(scopes, { id: "scp_marina", path: "root.elite.marina" }), marina);
  assert.equal(settingsScopeFor(scopes, { id: "scp_aq", path: "root.aquatics" }), aquatics);
});

test("a team (or any node below) edits the nearest branch or organisation above it", () => {
  assert.equal(settingsScopeFor(scopes, { id: "scp_u12", path: "root.elite.marina.u12" }), marina);
  assert.equal(settingsScopeFor(scopes, { id: "scp_region", path: "root.elite.north" }), org);
});

test("a path that only shares a prefix is not 'above' (marina2 is not under marina)", () => {
  assert.equal(settingsScopeFor(scopes, { id: "scp_m2", path: "root.elite.marina2" }), org);
});

test("no scopes: nothing to edit", () => {
  assert.equal(settingsScopeFor([], { id: "scp_marina", path: "root.elite.marina" }), null);
  assert.equal(settingsScopeFor([], null), null);
});
