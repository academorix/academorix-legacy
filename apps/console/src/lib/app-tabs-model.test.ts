import assert from "node:assert/strict";
import { test } from "node:test";

import {
  activateTab,
  closeOthers,
  closeTab,
  duplicateTab,
  fromStored,
  initialTabs,
  isTabPath,
  MAX_TABS,
  moveTab,
  navigateActive,
  openTab,
  setPinned,
  toStored,
  type AppTabsState,
} from "./app-tabs-model.ts";

const paths = (s: AppTabsState) => s.tabs.map((t) => t.path);
const start = () => initialTabs("/today", "Today", "a");

test("only a route is a tab path: one slash, no scheme, no host, no protocol-relative start", () => {
  for (const ok of ["/", "/people", "/finance/payouts?tab=open"])
    assert.equal(isTabPath(ok), true, ok);
  for (const bad of [
    "",
    "people",
    "//evil.test",
    "https://x.test/a",
    "/a b",
    "/a\\b",
    "javascript:1",
  ])
    assert.equal(isTabPath(bad), false, bad);
});

test("opening a route that is open activates its tab; a new route adds one and activates it", () => {
  let s = openTab(start(), "/people", "People", "b");
  assert.deepEqual(paths(s), ["/today", "/people"]);
  assert.equal(s.activeId, "b");
  s = openTab(s, "/today", "Today", "zz");
  assert.deepEqual(paths(s), ["/today", "/people"]);
  assert.equal(s.activeId, "a");
  assert.equal(openTab(s, "https://x.test", "x"), s);
});

test("the strip never holds more than MAX_TABS", () => {
  let s = start();
  for (let i = 0; i < MAX_TABS + 5; i++) s = openTab(s, `/p${i}`, `P${i}`, `t${i}`);
  assert.equal(s.tabs.length, MAX_TABS);
  assert.equal(duplicateTab(s, "a", "dup"), s);
});

test("duplicate makes a twin right after the original, on purpose, and activates it", () => {
  let s = openTab(start(), "/people", "People", "b");
  s = duplicateTab(s, "a", "a2");
  assert.deepEqual(
    s.tabs.map((t) => t.id),
    ["a", "a2", "b"],
  );
  assert.equal(s.activeId, "a2");
});

test("closing the active tab activates the next one, else the previous; the last tab stays", () => {
  let s = openTab(openTab(start(), "/b", "B", "b"), "/c", "C", "c");
  s = activateTab(s, "b");
  s = closeTab(s, "b");
  assert.equal(s.activeId, "c");
  s = closeTab(s, "c");
  assert.equal(s.activeId, "a");
  assert.equal(closeTab(s, "a"), s);
  const t = openTab(start(), "/b", "B", "b");
  assert.equal(closeTab(activateTab(t, "a"), "b").activeId, "a");
});

test("pinned tabs sit first, survive close others, and keep their own order", () => {
  let s = openTab(openTab(start(), "/b", "B", "b"), "/c", "C", "c");
  s = setPinned(s, "c", true);
  assert.deepEqual(
    s.tabs.map((t) => t.id),
    ["c", "a", "b"],
  );
  s = closeOthers(s, "a");
  assert.deepEqual(
    s.tabs.map((t) => t.id),
    ["c", "a"],
  );
  assert.equal(s.activeId, "a");
  s = setPinned(s, "c", false);
  assert.deepEqual(
    s.tabs.map((t) => t.id),
    ["c", "a"],
  );
});

test("a tab moves only inside its own group", () => {
  let s = openTab(openTab(openTab(start(), "/b", "B", "b"), "/c", "C", "c"), "/d", "D", "d");
  s = setPinned(setPinned(s, "a", true), "b", true);
  s = moveTab(s, "a", 5);
  assert.deepEqual(
    s.tabs.map((t) => t.id),
    ["b", "a", "c", "d"],
  );
  s = moveTab(s, "d", 0);
  assert.deepEqual(
    s.tabs.map((t) => t.id),
    ["b", "a", "d", "c"],
  );
});

test("the active tab follows the router: the route changes inside it", () => {
  const s = navigateActive(openTab(start(), "/b", "B", "b"), "/b/detail", "B detail");
  assert.deepEqual(paths(s), ["/today", "/b/detail"]);
  assert.equal(navigateActive(s, "//evil", "x"), s);
});

test("storage keeps paths, titles and pins only, and a restore trusts nothing", () => {
  let s = openTab(openTab(start(), "/b", "B", "b"), "/c", "C", "c");
  s = setPinned(activateTab(s, "b"), "c", true);
  const stored = toStored(s);
  assert.deepEqual(Object.keys(stored.tabs[0]!).sort(), ["path", "pinned", "title"]);
  const back = fromStored(JSON.parse(JSON.stringify(stored)), { path: "/", title: "Home" });
  assert.deepEqual(paths(back), paths(s));
  assert.equal(back.tabs.find((t) => t.id === back.activeId)!.path, "/b");
  for (const bad of [
    null,
    undefined,
    5,
    "x",
    {},
    { tabs: "no" },
    { tabs: [{ path: "//x" }, { path: 3 }] },
  ]) {
    const r = fromStored(bad, { path: "/home", title: "Home" });
    assert.deepEqual(paths(r), ["/home"], String(bad));
  }
  const dup = fromStored(
    { tabs: [{ path: "/a" }, { path: "/a" }, { path: "/b", pinned: true }], active: 99 },
    { path: "/", title: "" },
  );
  assert.deepEqual(paths(dup), ["/b", "/a"]);
  assert.equal(
    dup.tabs.some((t) => t.id === dup.activeId),
    true,
  );
});
