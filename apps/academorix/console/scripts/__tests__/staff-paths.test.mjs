#!/usr/bin/env node
/*
 * Staff / Coaches URLs: the edit drawer returns to the member's 360 profile at the canonical
 * `/people/staff/:id` or `/people/coaches/:id`, never the legacy `/staff/:id` / `/coaches/:id`
 * (a redirect kept for one release). Paths checked against the router's real route table.
 *
 *   node --test scripts/*.test.mjs    (= `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  staffListPath,
  staffProfilePath,
} from "../../src/components/dashboard/staff/staff-paths.ts";
import { canonicalPath } from "../../src/functions/legacy-routes.function.ts";

const router = readFileSync(new URL("../../src/app/router.tsx", import.meta.url), "utf8");
const flow = readFileSync(
  new URL("../../src/components/dashboard/staff/staff-edit-flow.tsx", import.meta.url),
  "utf8",
);

test("staff and coach profile paths are the canonical /people ones", () => {
  assert.equal(staffListPath(false), "/people/staff");
  assert.equal(staffListPath(true), "/people/coaches");
  assert.equal(staffProfilePath("stf_1", false), "/people/staff/stf_1");
  assert.equal(staffProfilePath("stf_1", true), "/people/coaches/stf_1");
});

test("no built path is a legacy URL, and each is where the old one redirected", () => {
  for (const coaches of [false, true]) {
    const p = staffProfilePath("stf_1", coaches);
    assert.equal(canonicalPath(p), null, `${p} is legacy`);
    assert.equal(canonicalPath(coaches ? "/coaches/stf_1" : "/staff/stf_1"), p);
    assert.equal(canonicalPath(staffListPath(coaches)), null);
  }
});

test("the router mounts a profile with an edit child under both lists", () => {
  for (const list of ["people/staff", "people/coaches"]) {
    const at = router.indexOf(`path: "${list}"`);
    assert.ok(at >= 0, `router has no ${list}`);
    const block = router.slice(at, at + 800);
    assert.match(block, /path: ":id"[\s\S]*?\{ path: "edit"/, `${list}/:id/edit missing`);
  }
});

test("the edit flow builds its return path with staffProfilePath, not a bare /staff or /coaches", () => {
  assert.match(flow, /staffProfilePath\(id, coaches\)/);
  assert.doesNotMatch(flow, /["`]\/(staff|coaches)["`/]/);
});
