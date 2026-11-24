#!/usr/bin/env node
/*
 * Sidebar behaviour (2026-11 shell review): a group header only opens / closes (never
 * navigates), the sidebar is an accordion, and the current page's group re-opens on a route change.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  accordionFromKeys,
  isGroupMarked,
  openForRoute,
  toggleGroup,
} from "../src/components/dashboard/nav-model.ts";

const set = (...k) => new Set(k);

test("pressing a closed group opens it and closes every other", () => {
  assert.deepEqual([...toggleGroup(set("people"), "teams")], ["teams"]);
});

test("pressing the open group closes it (and leaves nothing open)", () => {
  assert.equal(toggleGroup(set("teams"), "teams").size, 0);
});

test("the chevron's expanded set reduces to the newly opened group", () => {
  assert.deepEqual([...accordionFromKeys(set("people"), ["people", "teams"])], ["teams"]);
  assert.equal(accordionFromKeys(set("people"), []).size, 0);
  // Keys that were already open stay (at most one).
  assert.equal(accordionFromKeys(set("a", "b"), ["a", "b"]).size, 1);
});

test("a route change opens the page's group and closes the rest", () => {
  assert.deepEqual([...openForRoute(set("people"), "teams")], ["teams"]);
  assert.deepEqual([...openForRoute(set("teams"), "teams")], ["teams"]);
  // A page outside every group (Overview) leaves what the person opened alone.
  assert.deepEqual([...openForRoute(set("people"), null)], ["people"]);
});

test("the group of the current page stays marked while it is closed", () => {
  assert.equal(isGroupMarked("teams", "teams"), true);
  assert.equal(isGroupMarked("people", "teams"), false);
  assert.equal(isGroupMarked("people", null), false);
});

test("the nav tree never navigates from a group header", () => {
  const src = readFileSync(
    new URL("../src/components/dashboard/nav-tree.tsx", import.meta.url),
    "utf8",
  );
  assert.ok(!/useNavigate|navigate\(/.test(src), "NavTree must not call navigate()");
  // Pages navigate through their `href`; groups have no href.
  assert.ok(/onAction=\{\(\) => setExpanded\(toggleGroup\(expanded, e\.id\)\)\}/.test(src));
  // ACA-2128: both handlers read the rendered set, never the latest state.
  assert.ok(/setExpanded\(accordionFromKeys\(expanded, /.test(src));
});

test("ACA-2128: a header press and the tree report agree, so another group opens after a page in the first", () => {
  // The group of the current page is open; the person presses another group header. Both
  // handlers fire, each from the rendered set: they must reach the same answer in any order.
  const rendered = set("people");
  const fromPress = toggleGroup(rendered, "teams");
  const fromTree = accordionFromKeys(rendered, ["people", "teams"]);
  assert.deepEqual([...fromPress], ["teams"]);
  assert.deepEqual([...fromTree], ["teams"]);
  // The old bug: the tree report read the state the press had just set, and reopened people.
  assert.deepEqual([...accordionFromKeys(fromPress, ["people", "teams"])], ["people"]);
});
