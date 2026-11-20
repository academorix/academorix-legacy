import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/*
 * React dependency lint (react-hooks/exhaustive-deps, react/memo-dependencies) cleared without
 * changing when anything re-runs. Each case pins the change in the source.
 */
const read = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");

test("resource-table: the view state helpers are callbacks, so memos list them, not the raw state", () => {
  const src = read("components/dashboard/crud/resource-table.tsx");
  // filterValue changes with `local`, currentState with what it reads: the memos re-run exactly as
  // they did when they listed filters, local, text, sort and hidden.
  assert.match(
    src,
    /const filterValue = useCallback\(\s*\(f: ResourceFilter<T>\) => f\.value \?\? local\[f\.id\] \?\? ALL,\s*\[local\],?\s*\);/,
  );
  assert.match(src, /\[filters, filterValue, text, sort, hidden\],\s*\);/);
  assert.match(src, /\}, \[currentState, defaultState, mem\.views\]\);/);
  assert.match(src, /\}, \[filters, filterValue, activeFilters\.length, clearAll, t, tableId\]\);/);
});

test("an answer's list is one array per answer, so memos built on it run when the data changes", () => {
  assert.match(
    read("components/dashboard/registers/registers-view.tsx"),
    /const rows = useMemo\(\(\) => registers\.data \?\? \[\], \[registers\.data\]\);/,
  );
  assert.match(
    read("components/studio/plan-builder.tsx"),
    /const drills = useMemo\(\(\) => drillsQ\.data \?\? \[\], \[drillsQ\.data\]\);/,
  );
  const ui = read("lib/ui-state.ts");
  assert.match(ui, /\[settings\.data, key\],/);
  assert.match(ui, /\[local, serverValue\]\);/);
  assert.match(
    read("components/operator/operator-view.tsx"),
    /const n = useCallback\([^\n]*format\.number\(v\)\), \[format\]\);/,
  );
});

test("an effect's trigger stays, with the reason on its dependency line", () => {
  const cases = [
    ["components/dashboard/care/messages-view.tsx", "a new message is the trigger"],
    ["components/dashboard/pickers/entity-combobox.tsx", "hasLoad is the trigger"],
    ["components/platform/table-layout-sync.tsx", "a different person or academy is the trigger"],
    ["lib/tenancy.tsx", "a new tenant is the trigger"],
    ["components/dashboard/notifications/bell.tsx", "items.length is the trigger"],
    ["components/dashboard/desktop-menu.tsx", "`locale` is the trigger"],
    ["components/onboarding/desktop-welcome.tsx", "a new page is the trigger"],
  ];
  for (const [file, reason] of cases)
    assert.ok(
      read(file).includes(
        `oxlint-disable-next-line react/exhaustive-effect-dependencies -- ${reason}`,
      ),
      file,
    );
});

test("pure helpers move out of render, so nothing lists them", () => {
  const res = read("components/dashboard/crud/use-resource.ts");
  assert.match(res, /^function capitalise\(s: string\): string \{/m);
  assert.doesNotMatch(res, /const cap = /);
  const notes = read("components/dashboard/my-notifications-view.tsx");
  assert.match(notes, /^function openNotificationsDrawer\(\) \{/m);
  assert.match(notes, /setTimeout\(openNotificationsDrawer, 0\)/);
});

test("a hook's chosen trigger stays, with the reason on its dependency line", () => {
  const cases = [
    ["components/dashboard/tenancy/scope-picker.tsx", "a single offered scope is picked once"],
    ["components/dashboard/settings/connect-oauth.ts", "runs once per return from the provider"],
    [
      "components/dashboard/notifications/send-announcement.tsx",
      "only the three audience fields matter",
    ],
    ["components/dashboard/settings/settings-shell.tsx", "modulesVersion is the trigger"],
  ];
  for (const [file, reason] of cases) assert.ok(read(file).includes(` -- ${reason}`), file);
});

test("a hook lists exactly what it reads", () => {
  const canvas = read("components/studio/board-canvas.tsx");
  assert.match(canvas, /const onZoom = props\.onZoom;/);
  assert.match(canvas, /\}, \[view\.scale, vb, size\.w, size\.h, onZoom\]\);/);
  const steps = read("components/dashboard/marketing/campaign-wizard/steps.tsx");
  assert.match(steps, /const channels = overview\.data\?\.channels;/);
  assert.match(steps, /\}, \[channels, smsStatus, smsOk, t\]\);/);
});

test("the board editor's analytics fire once per change, with the reason on the line", () => {
  const src = read("components/studio/board-editor.tsx");
  for (const reason of [
    "once per status change, not per participant count",
    "once each time the soft lock appears",
    "the selection and going live are the triggers",
  ])
    assert.ok(src.includes(`react-hooks/exhaustive-deps -- ${reason}`), reason);
});

test("resource-table: the two URL effects keep their chosen triggers, with the reason on the line", () => {
  const src = read("components/dashboard/crud/resource-table.tsx");
  assert.match(
    src,
    /oxlint-disable-next-line react-hooks\/exhaustive-deps -- runs on an address change only[^\n]*\n\s*\}, \[ownsUrl, location\.pathname, location\.search\]\);/,
  );
  assert.match(
    src,
    /oxlint-disable-next-line react-hooks\/exhaustive-deps -- writes the URL when the table's state changes[^\n]*\n\s*\}, \[ownsUrl, hydrated, location\.pathname, text, filterSig, sortSig, current, tab, layout, group\]\);/,
  );
  assert.match(src, /useEffect\(\(\) => setPage\(1\), \[q, local, filterValues\]\);/);
});
