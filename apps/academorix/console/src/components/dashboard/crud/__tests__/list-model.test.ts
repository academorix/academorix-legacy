import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  ALL_VIEW,
  escapeAction,
  footerCounts,
  groupRows,
  isChanged,
  orderRowActions,
  quickActions,
  readListUrl,
  resolveTab,
  writeListUrl,
} from "../list-model.ts";
import type { TableView, TableViewState } from "../table-memory.ts";

const defaults: TableViewState = { filters: { status: "all" }, search: "", hidden: [] };
const views: TableView[] = [
  { id: "view:late", label: "Late", filters: { status: "overdue" }, search: "", hidden: [] },
];

describe("list address keys", () => {
  it("round-trips view, layout and group and keeps other keys", () => {
    const out = writeListUrl(new URLSearchParams("q=ali&tab=x"), {
      view: "view:late",
      layout: "cards",
      group: "status",
    });
    assert.equal(out.get("q"), "ali");
    assert.deepEqual(readListUrl(out), { view: "view:late", layout: "cards", group: "status" });
  });
  it("never writes the defaults", () => {
    const out = writeListUrl(new URLSearchParams("view=old&layout=cards"), {
      view: ALL_VIEW,
      layout: "table",
    });
    assert.equal(out.toString(), "");
  });
  it("ignores a layout it does not know", () => {
    assert.deepEqual(readListUrl(new URLSearchParams("layout=wall")), {});
  });
});

describe("Changed", () => {
  it("is quiet on the view's own state and shown when a filter moved", () => {
    assert.equal(isChanged(views, ALL_VIEW, defaults, defaults, "all"), false);
    const moved = { ...defaults, filters: { status: "active" } };
    assert.equal(isChanged(views, ALL_VIEW, moved, defaults, "all"), true);
    assert.equal(isChanged(views, "view:late", moved, defaults, "all"), true);
    assert.equal(
      isChanged(
        views,
        "view:late",
        { ...defaults, filters: { status: "overdue" } },
        defaults,
        "all",
      ),
      false,
    );
  });
  it("a tab that no longer exists is never Changed, and resolves to the first tab", () => {
    assert.equal(isChanged(views, "view:gone", defaults, defaults, "all"), false);
    assert.equal(resolveTab(views, "view:gone"), ALL_VIEW);
    assert.equal(resolveTab(views, "view:late"), "view:late");
    assert.equal(resolveTab(views, undefined), ALL_VIEW);
  });
});

describe("row menu order", () => {
  const actions = [
    { id: "archive", tone: "danger" as const },
    { id: "suspend" },
    { id: "edit", icon: 1 },
    { id: "open", icon: 1 },
    { id: "message", icon: 1 },
  ];
  it("puts open, edit, message first, the rest in declared order, danger last", () => {
    assert.deepEqual(
      orderRowActions(actions).map((a) => a.id),
      ["open", "edit", "message", "suspend", "archive"],
    );
  });
  it("picks at most two quick icons, never danger or not-now ones", () => {
    const ordered = orderRowActions(actions);
    assert.deepEqual(
      quickActions(ordered).map((a) => a.id),
      ["open", "edit"],
    );
    assert.deepEqual(
      quickActions([{ id: "open", icon: 1, notNow: "No access" }, ...ordered.slice(1)]).map(
        (a) => a.id,
      ),
      ["edit", "message"],
    );
    assert.deepEqual(
      quickActions([{ id: "void", tone: "danger" as const, icon: 1, quick: true }]),
      [],
    );
  });
  it("an action that asks to be quick wins over the default ids", () => {
    const picked = quickActions([
      { id: "open", icon: 1 },
      { id: "download", icon: 1, quick: true },
    ]);
    assert.deepEqual(
      picked.map((a) => a.id),
      ["download"],
    );
  });
});

describe("grouping and footer", () => {
  it("keeps first-seen group order and puts the empty group last", () => {
    const g = groupRows(["b1", "a1", "", "b2"], (s) => s.slice(0, 1));
    assert.deepEqual(
      g.map((x) => [x.key, x.rows]),
      [
        ["b", ["b1", "b2"]],
        ["a", ["a1"]],
        ["", [""]],
      ],
    );
  });
  it("counts the page", () => {
    assert.deepEqual(footerCounts(2, 20, 45, 3), { from: 21, to: 40, total: 45, selected: 3 });
    assert.deepEqual(footerCounts(1, 20, 0, 0), { from: 0, to: 0, total: 0, selected: 0 });
  });
});

describe("Esc", () => {
  const base = { selectedCount: 2, overlayOpen: false, typing: false, handled: false };
  it("clears a selection when nothing else wants the key", () => {
    assert.equal(escapeAction(base), "clear");
  });
  it("leaves the key to a dialog, a field or whoever handled it", () => {
    assert.equal(escapeAction({ ...base, overlayOpen: true }), "none");
    assert.equal(escapeAction({ ...base, typing: true }), "none");
    assert.equal(escapeAction({ ...base, handled: true }), "none");
    assert.equal(escapeAction({ ...base, selectedCount: 0 }), "none");
  });
});
