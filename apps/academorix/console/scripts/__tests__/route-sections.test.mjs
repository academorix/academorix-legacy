/** The console build groups small lazy modules by route section, never across sections or from the first load. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  routeSectionChunks,
  sectionOf,
  sectionsReaching,
} from "../../src/build/route-sections.plugin.ts";

const S = "/r/apps/academorix/console/src/";
const ENTRY = `${S}main.tsx`;
const ROUTER = `${S}app/router.tsx`;
const view = (name) => `${S}components/dashboard/${name}`;

/** A module graph from `id: [static imports, dynamic imports]`. */
const graphOf = (edges) => (id) =>
  edges[id]
    ? { importedIds: edges[id][0] ?? [], dynamicallyImportedIds: edges[id][1] ?? [] }
    : null;

test("a section is named by the folder of its entry, plumbing and features are none", () => {
  assert.equal(sectionOf(view("finance-view.tsx")), "money");
  assert.equal(sectionOf(view("staff/staff-profile.tsx")), "people");
  assert.equal(sectionOf(view("attendance/check-in-view.tsx")), "schedule");
  assert.equal(sectionOf(view("somewhere-new/x.tsx")), "dashboard-somewhere-new");
  assert.equal(sectionOf(`${S}routes/athletes.tsx`), "routes");
  assert.equal(sectionOf(`${S}components/website/x.tsx`), null);
  assert.equal(sectionOf(view("venue/venue-editor-view.tsx")), null);
  assert.equal(sectionOf(view("crud/resource-table.tsx")), null);
  assert.equal(sectionOf(`${S}components/platform/import-drawer.tsx`), null);
  assert.equal(sectionOf("/r/node_modules/x/index.js"), null);
});

const edges = {
  [ENTRY]: [[ROUTER, `${S}lib/session.ts`]],
  [ROUTER]: [
    [],
    [view("finance-view.tsx"), view("staff-view.tsx"), view("venue/venue-editor-view.tsx")],
  ],
  // the session module (first load) imports a helper lazily, outside the router
  [`${S}lib/session.ts`]: [[], [view("schedule/purge.ts")]],
  [view("finance-view.tsx")]: [[view("finance-only.ts"), view("shared.ts")], []],
  [view("staff-view.tsx")]: [
    [view("staff-only.ts"), view("shared.ts")],
    [view("staff/staff-profile.tsx")],
  ],
  [view("staff/staff-profile.tsx")]: [[view("staff-only.ts"), view("staff-profile-only.ts")], []],
  [view("venue/venue-editor-view.tsx")]: [[view("venue-only.ts"), view("finance-only.ts")], []],
  [view("schedule/purge.ts")]: [[view("purge-only.ts")], []],
  [view("finance-only.ts")]: [[], []],
  [view("shared.ts")]: [[], []],
  [view("staff-only.ts")]: [[], []],
  [view("staff-profile-only.ts")]: [[], []],
  [view("venue-only.ts")]: [[], []],
  [view("purge-only.ts")]: [[], []],
};

test("a module joins a section only when every lazy entry reaching it is in that section", () => {
  const name = routeSectionChunks(ENTRY, ROUTER);
  const g = graphOf(edges);
  assert.equal(name(view("staff-only.ts"), g), "route-people");
  assert.equal(name(view("staff-profile-only.ts"), g), "route-people");
  assert.equal(name(view("staff-view.tsx"), g), "route-people");
  assert.equal(name(view("finance-view.tsx"), g), "route-money");
  // reached by two sections: stays a shared chunk
  assert.equal(name(view("shared.ts"), g), null);
  // reached by a section and by a feature that is no section
  assert.equal(name(view("finance-only.ts"), g), null);
  assert.equal(name(view("venue-only.ts"), g), null);
  assert.equal(name(view("venue/venue-editor-view.tsx"), g), null);
});

test("the first load and what it asks for outside the router are never grouped", () => {
  const name = routeSectionChunks(ENTRY, ROUTER);
  const g = graphOf(edges);
  assert.equal(name(ROUTER, g), null);
  assert.equal(name(`${S}lib/session.ts`, g), null);
  assert.equal(name(view("schedule/purge.ts"), g), null);
  assert.equal(name(view("purge-only.ts"), g), null);
  assert.equal(name("/r/node_modules/react/index.js", g), null);
  assert.equal(name("\0virtual:x", g), null);
});

test("a module the first load imports statically is not lazy", () => {
  const withStatic = { ...edges, [ENTRY]: [[ROUTER, view("staff-only.ts")]] };
  const name = routeSectionChunks(ENTRY, ROUTER);
  assert.equal(name(view("staff-only.ts"), graphOf(withStatic)), null);
});

test("sectionsReaching follows lazy imports made from inside a section", () => {
  const g = graphOf(edges);
  const reaching = sectionsReaching(g, new Set([ENTRY, ROUTER, `${S}lib/session.ts`]), ROUTER);
  assert.deepEqual([...reaching.get(view("staff-profile-only.ts"))], ["people"]);
  assert.deepEqual([...reaching.get(view("shared.ts"))].sort(), ["money", "people"]);
});

const PKG = "/r/packages/platform/web-ui/src/";
const KIT = "/r/packages/platform/console-kit/src/";

test("modules moved into the shared packages are grouped by section like the console's own", () => {
  const moved = {
    [ENTRY]: [[ROUTER], []],
    [ROUTER]: [[], [view("finance-view.tsx"), view("staff-view.tsx")]],
    [view("finance-view.tsx")]: [
      [`${PKG}kpi/kpi.tsx`, `${KIT}datetime.ts`, `${PKG}first-load.ts`],
      [],
    ],
    [view("staff-view.tsx")]: [[`${KIT}datetime.ts`, "/r/packages/academorix/other/src/x.ts"], []],
    [`${PKG}kpi/kpi.tsx`]: [[], []],
    [`${KIT}datetime.ts`]: [[], []],
    [`${PKG}first-load.ts`]: [[], []],
    ["/r/packages/academorix/other/src/x.ts"]: [[], []],
  };
  const name = routeSectionChunks(ENTRY, ROUTER);
  const g = graphOf(moved);
  // only the money section reaches the KPI tile
  assert.equal(name(`${PKG}kpi/kpi.tsx`, g), "route-money");
  // two sections share the date words: a shared chunk
  assert.equal(name(`${KIT}datetime.ts`, g), null);
  // a package outside the two is left to the build
  assert.equal(name("/r/packages/academorix/other/src/x.ts", g), null);
  assert.equal(name("/r/packages/platform/web-ui/node_modules/react/index.js", g), null);
  // what the first load imports is never grouped, from a package either
  const firstLoad = { ...moved, [ENTRY]: [[ROUTER, `${PKG}first-load.ts`], []] };
  assert.equal(routeSectionChunks(ENTRY, ROUTER)(`${PKG}first-load.ts`, graphOf(firstLoad)), null);
});
