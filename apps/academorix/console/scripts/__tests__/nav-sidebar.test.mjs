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
} from "../../src/components/dashboard/nav-model.ts";

const set = (...k) => new Set(k);

/** A press on a group header: the tree toggles the key in the set it was given and reports it. */
const press = (open, id) => {
  const next = new Set(open);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return accordionFromKeys(open, next);
};

test("pressing a closed group opens it and closes every other", () => {
  assert.deepEqual([...press(set("people"), "teams")], ["teams"]);
  assert.deepEqual([...press(set(), "teams")], ["teams"]);
});

test("pressing the open group closes it (and leaves nothing open)", () => {
  assert.equal(press(set("teams"), "teams").size, 0);
});

test("ACA-2128: after a page in one group, another group opens on the first press", () => {
  // The route opened People (a page in it was picked); the next press on Teams opens Teams.
  const afterRoute = openForRoute(set(), "people");
  assert.deepEqual([...press(afterRoute, "teams")], ["teams"]);
  // And the press after that on People opens People again.
  assert.deepEqual([...press(press(afterRoute, "teams"), "people")], ["people"]);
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
    new URL("../../src/components/dashboard/nav-tree.tsx", import.meta.url),
    "utf8",
  );
  assert.ok(!/useNavigate|navigate\(/.test(src), "NavTree must not call navigate()");
  // Pages navigate through their `href`; groups have no href.
  assert.ok(/onExpandedChange=\{\(keys\) => setExpanded\(\(s\) => accordionFromKeys\(/.test(src));
});

test("ACA-2128: an expandable group header has no onAction of its own", () => {
  const src = readFileSync(
    new URL("../../src/components/dashboard/nav-tree.tsx", import.meta.url),
    "utf8",
  );
  // The tree toggles a row with children itself; an own onAction runs first and the tree's
  // toggle second, whose expanded set then re-opens the group that was open before.
  assert.ok(!/toggleGroup/.test(src), "the group header must not toggle by hand");
  assert.ok(/<Sidebar\.MenuItem key=\{e\.id\} id=\{e\.id\} textValue=\{text\}>/.test(src));
});

test("the nav tree follows the route and the rail during render, not in an effect", () => {
  const tree = readFileSync(
    new URL("../../src/components/dashboard/nav-tree.tsx", import.meta.url),
    "utf8",
  );
  // A route change opens the current page's group (openForRoute), once per new route.
  assert.match(
    tree,
    /if \(seenRoute !== routeKey\) \{\s*setSeenRoute\(routeKey\);\s*setExpanded\(\(s\) => openForRoute\(s, currentGroup\)\);/,
  );
  // Leaving the rail closes the flyout.
  assert.match(
    tree,
    /if \(seenRail !== rail\) \{\s*setSeenRail\(rail\);\s*if \(!rail\) setFlyout\(null\);/,
  );
  assert.doesNotMatch(tree, /useEffect\(/);
});
