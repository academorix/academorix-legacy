import assert from "node:assert/strict";
import { test } from "node:test";

import { commandMenu, MENU_ACADEMY_LIMIT, menuTarget, opensMenu } from "../command-menu.ts";

const academies = [
  { id: "t2", name: "Desert Falcons Basketball", slug: "desert-falcons" },
  { id: "t1", name: "Ace Tennis Club", slug: "ace-tennis" },
  { id: "t3", name: "Élite Sports Academy", slug: "elite" },
];
const pages = [
  { id: "tenants", to: "/tenants", label: "Academies", section: "Academies" },
  { id: "prices", to: "/prices", label: "Prices", section: "Revenue" },
  { id: "support", to: "/support", label: "Support access", section: "Support" },
];

test("an empty field lists every page and the academies by name", () => {
  const r = commandMenu("  ", academies, pages);
  assert.deepEqual(
    r.academies.map((a) => a.id),
    ["t1", "t2", "t3"],
  );
  assert.equal(r.pages.length, 3);
  assert.equal(r.moreAcademies, 0);
});

test("typing matches academy names and addresses, ignoring case and accents", () => {
  assert.deepEqual(
    commandMenu("elite", academies, pages).academies.map((a) => a.id),
    ["t3"],
  );
  assert.deepEqual(
    commandMenu("FALCONS", academies, pages).academies.map((a) => a.id),
    ["t2"],
  );
  assert.deepEqual(
    commandMenu("ace-ten", academies, pages).academies.map((a) => a.id),
    ["t1"],
  );
});

test("typing matches a page by its label or its section", () => {
  assert.deepEqual(
    commandMenu("revenue", academies, pages).pages.map((p) => p.id),
    ["prices"],
  );
  assert.deepEqual(
    commandMenu("support", academies, pages).pages.map((p) => p.id),
    ["support"],
  );
});

test("the academies are capped and the rest is counted", () => {
  const many = Array.from({ length: MENU_ACADEMY_LIMIT + 3 }, (_, i) => ({
    id: `a${i}`,
    name: `Academy ${String(i).padStart(2, "0")}`,
    slug: `a${i}`,
  }));
  const r = commandMenu("academy", many, pages);
  assert.equal(r.academies.length, MENU_ACADEMY_LIMIT);
  assert.equal(r.moreAcademies, 3);
});

test("an item id leads to the academy's page or the nav page; anything else nowhere", () => {
  assert.equal(menuTarget("academy:t1", pages), "/tenants/t1");
  assert.equal(menuTarget("academy:a b", pages), "/tenants/a%20b");
  assert.equal(menuTarget("page:prices", pages), "/prices");
  assert.equal(menuTarget("page:missing", pages), null);
  assert.equal(menuTarget("academy:", pages), null);
  assert.equal(menuTarget("other", pages), null);
});

test("⌘K or Ctrl+K open the menu anywhere; / only outside a field", () => {
  const e = (
    key: string,
    mods: Partial<Record<"metaKey" | "ctrlKey" | "altKey" | "shiftKey", boolean>> = {},
  ) => ({
    key,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    ...mods,
  });
  assert.equal(opensMenu(e("k", { metaKey: true }), true), true);
  assert.equal(opensMenu(e("K", { ctrlKey: true }), false), true);
  assert.equal(opensMenu(e("k"), false), false);
  assert.equal(opensMenu(e("k", { metaKey: true, ctrlKey: true }), false), false);
  assert.equal(opensMenu(e("k", { metaKey: true, altKey: true }), false), false);
  assert.equal(opensMenu(e("/"), false), true);
  assert.equal(opensMenu(e("/"), true), false);
  assert.equal(opensMenu(e("/", { metaKey: true }), false), false);
});
