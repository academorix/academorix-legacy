import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ACADEMY_COLUMNS,
  builtInFilters,
  canSaveView,
  currentView,
  DEFAULT_VIEW_STATE,
  hiddenFromShown,
  HIDEABLE_COLUMNS,
  MAX_SAVED_VIEWS,
  parseSavedViews,
  parseViewState,
  removeView,
  saveView,
  serializeSavedViews,
  shownColumns,
  sortAcademies,
  viewName,
  type AcademiesViewState,
  type SavedView,
  type SortableAcademy,
} from "../academies-views.ts";

const state = (over: Partial<AcademiesViewState> = {}): AcademiesViewState => ({
  ...DEFAULT_VIEW_STATE,
  hidden: [],
  ...over,
});

test("the columns control never hides the name or the row actions", () => {
  assert.ok(!HIDEABLE_COLUMNS.includes("name"));
  assert.ok(!HIDEABLE_COLUMNS.includes("actions"));
  assert.deepEqual(shownColumns([]), [...ACADEMY_COLUMNS]);
  const shown = shownColumns(["slug", "country"]);
  assert.ok(!shown.includes("slug") && !shown.includes("country"));
  assert.equal(shown[0], "name");
  assert.equal(shown.at(-1), "actions");
  assert.deepEqual(hiddenFromShown(["name", "billing", "monthly"]).includes("owner"), true);
  assert.deepEqual(hiddenFromShown(ACADEMY_COLUMNS), []);
  assert.ok(!hiddenFromShown([]).includes("name"));
});

const a = (name: string, over: Partial<SortableAcademy> = {}): SortableAcademy => ({
  name,
  plan: "pro",
  createdAt: "2026-01-01T00:00:00.000Z",
  usage: { athletes: 10 },
  ...over,
});

test("sorting by monthly puts the unknown last both ways and ties in name order", () => {
  const rows = [
    a("Delta", { monthly: null }),
    a("Bravo", { monthly: { amountMinor: 49_900 } }),
    a("Alpha", { monthly: { amountMinor: 0 } }),
    a("Charlie", { monthly: { amountMinor: 49_900 } }),
  ];
  const up = sortAcademies(rows, { column: "monthly", direction: "ascending" }).map((r) => r.name);
  assert.deepEqual(up, ["Alpha", "Bravo", "Charlie", "Delta"]);
  const down = sortAcademies(rows, { column: "monthly", direction: "descending" }).map(
    (r) => r.name,
  );
  assert.deepEqual(down, ["Bravo", "Charlie", "Alpha", "Delta"]);
  assert.deepEqual(
    sortAcademies(rows, null).map((r) => r.name),
    rows.map((r) => r.name),
  );
});

test("sorting by last active, athletes, plan, created and name", () => {
  const rows = [
    a("Bravo", { lastActiveAt: "2026-11-20T00:00:00.000Z", usage: { athletes: 5 }, plan: "team" }),
    a("Alpha", { lastActiveAt: null, usage: { athletes: null }, plan: null }),
    a("Charlie", {
      lastActiveAt: "2026-11-29T00:00:00.000Z",
      usage: { athletes: 50 },
      createdAt: "2025-01-01T00:00:00.000Z",
    }),
  ];
  const names = (column: Parameters<typeof sortAcademies>[1]) =>
    sortAcademies(rows, column).map((r) => r.name);
  assert.deepEqual(names({ column: "lastActive", direction: "descending" }), [
    "Charlie",
    "Bravo",
    "Alpha",
  ]);
  assert.deepEqual(names({ column: "athletes", direction: "ascending" }), [
    "Bravo",
    "Charlie",
    "Alpha",
  ]);
  assert.deepEqual(names({ column: "plan", direction: "ascending" }), [
    "Charlie",
    "Bravo",
    "Alpha",
  ]);
  assert.deepEqual(names({ column: "created", direction: "ascending" }), [
    "Charlie",
    "Alpha",
    "Bravo",
  ]);
  assert.deepEqual(names({ column: "name", direction: "descending" }), [
    "Charlie",
    "Bravo",
    "Alpha",
  ]);
});

test("built-in views set only filters and read as selected whatever the sort or columns", () => {
  assert.deepEqual(builtInFilters("founding"), {
    lifecycle: "all",
    billing: "all",
    plan: "all",
    region: "all",
    founding: true,
  });
  assert.deepEqual(currentView(state(), []), { kind: "builtIn", id: "all" });
  assert.deepEqual(
    currentView(
      state({ billing: "trial", sort: { column: "monthly", direction: "descending" } }),
      [],
    ),
    { kind: "builtIn", id: "trial" },
  );
  assert.deepEqual(currentView(state({ billing: "pastDue" }), []), {
    kind: "builtIn",
    id: "pastDue",
  });
  assert.deepEqual(currentView(state({ founding: true }), []), { kind: "builtIn", id: "founding" });
  assert.equal(currentView(state({ region: "ksa" }), []), null);
});

test("a saved view wins when filters, sort and columns all match", () => {
  const mine = state({ region: "ksa", sort: { column: "lastActive", direction: "descending" } });
  const views = saveView([], "Saudi, quiet first", mine, "v1");
  assert.deepEqual(currentView(mine, views), { kind: "saved", id: "v1" });
  assert.equal(currentView({ ...mine, hidden: ["slug"] }, views), null);
  assert.equal(currentView({ ...mine, sort: null }, views), null);
  // A saved view equal to a built-in one reads as the saved one.
  const trial = saveView(views, "Trials", state({ billing: "trial" }), "v2");
  assert.deepEqual(currentView(state({ billing: "trial" }), trial), { kind: "saved", id: "v2" });
});

test("view names are trimmed, 1 to 40 characters, and the same name updates its view", () => {
  assert.equal(viewName("  Gulf   trials "), "Gulf trials");
  assert.equal(viewName("   "), null);
  assert.equal(viewName("x".repeat(41)), null);
  const one = saveView([], "Gulf", state({ region: "uae" }), "v1");
  const two = saveView(one, "GULF", state({ region: "ksa" }), "v9");
  assert.equal(two.length, 1);
  assert.equal(two[0]?.id, "v1");
  assert.equal(two[0]?.name, "GULF");
  assert.equal(two[0]?.state.region, "ksa");
  assert.deepEqual(saveView(one, " ", state(), "v2"), one);
  assert.deepEqual(removeView(two, "v1"), []);
});

test("at most twelve views; a full list still updates a view by name", () => {
  let views: SavedView[] = [];
  for (let i = 0; i < MAX_SAVED_VIEWS; i += 1)
    views = saveView(views, `View ${i}`, state(), `v${i}`);
  assert.equal(views.length, MAX_SAVED_VIEWS);
  assert.equal(canSaveView(views, "One more"), false);
  assert.equal(saveView(views, "One more", state(), "vx").length, MAX_SAVED_VIEWS);
  assert.equal(canSaveView(views, "view 3"), true);
});

test("saved views survive the round trip and anything malformed is dropped", () => {
  const views = saveView(
    [],
    "Past due in KSA",
    state({
      billing: "pastDue",
      region: "ksa",
      hidden: ["slug", "country"],
      sort: { column: "monthly", direction: "descending" },
    }),
    "v1",
  );
  assert.deepEqual(parseSavedViews(serializeSavedViews(views)), views);
  assert.deepEqual(parseSavedViews(null), []);
  assert.deepEqual(parseSavedViews("not json"), []);
  assert.deepEqual(parseSavedViews('{"id":"v1"}'), []);
  const raw = JSON.stringify([
    { id: "v1", name: "Good", state: {} },
    { id: "v1", name: "Duplicate id", state: {} },
    { id: "<script>", name: "Bad id", state: {} },
    { id: "v2", name: "", state: {} },
    { id: "v3", name: 7, state: {} },
    null,
  ]);
  assert.deepEqual(
    parseSavedViews(raw).map((v) => v.id),
    ["v1"],
  );
});

test("a stored state is read back word by word, unknown words falling back", () => {
  assert.deepEqual(
    parseViewState({
      lifecycle: "dancing",
      billing: "trial",
      plan: "x".repeat(65),
      region: "ksa",
      founding: "yes",
      sort: { column: "owner", direction: "descending" },
      hidden: ["name", "slug", "slug", "nonsense", "actions"],
    }),
    {
      lifecycle: "all",
      billing: "trial",
      plan: "all",
      region: "ksa",
      founding: false,
      sort: null,
      hidden: ["slug"],
    },
  );
  assert.deepEqual(parseViewState(null), { ...DEFAULT_VIEW_STATE, hidden: [] });
  assert.deepEqual(parseViewState({ sort: { column: "monthly" } }).sort, {
    column: "monthly",
    direction: "ascending",
  });
});
