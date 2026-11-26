import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  HOME_KINDS,
  HOME_KIND_DEFS,
  greetingPeriod,
  homeKindForRole,
  isHomeKind,
  needsYouRows,
  pickerKinds,
  widgetsWithoutAccess,
} from "./role-home-model";

describe("homeKindForRole", () => {
  const base = { teamScoped: false, canReports: true };
  it("sends each role to its own home", () => {
    assert.equal(homeKindForRole({ ...base, role: "front_desk" }), "desk");
    assert.equal(homeKindForRole({ ...base, role: "finance" }), "finance");
    assert.equal(homeKindForRole({ ...base, role: "medical" }), "medical");
    assert.equal(homeKindForRole({ ...base, role: "dsl" }), "safeguarding");
    assert.equal(homeKindForRole({ ...base, role: "owner" }), "overview");
    assert.equal(homeKindForRole({ ...base, role: "branch_manager" }), "overview");
  });
  it("a team-scoped coach lands on the coach home whatever else holds", () => {
    assert.equal(homeKindForRole({ role: "coach", teamScoped: true, canReports: true }), "coach");
  });
  it("a role without reports falls back to the desk's today", () => {
    assert.equal(homeKindForRole({ role: "viewer", teamScoped: false, canReports: false }), "desk");
    assert.equal(homeKindForRole({ role: null, teamScoped: false, canReports: false }), "desk");
  });
});

describe("home kinds", () => {
  it("every kind has a definition with its own dashboard id", () => {
    const ids = HOME_KINDS.map((k) => HOME_KIND_DEFS[k].dashboardId);
    assert.equal(new Set(ids).size, HOME_KINDS.length);
  });
  it("keeps the stored dashboard ids of the dashboards that already exist", () => {
    assert.deepEqual(
      ["overview", "coach", "desk", "finance", "medical"].map(
        (k) => HOME_KIND_DEFS[k as keyof typeof HOME_KIND_DEFS].dashboardId,
      ),
      ["overview", "coach", "desk", "finance", "medical"],
    );
  });
  it("medical has no band", () => {
    assert.equal(HOME_KIND_DEFS.medical.band, false);
    assert.equal(HOME_KIND_DEFS.finance.band, true);
  });
  it("isHomeKind", () => {
    assert.equal(isHomeKind("finance"), true);
    assert.equal(isHomeKind("nope"), false);
    assert.equal(isHomeKind(null), false);
  });
  it("the picker lists the person's own home first, each kind once", () => {
    const list = pickerKinds("finance");
    assert.equal(list[0], "finance");
    assert.equal(list.length, HOME_KINDS.length);
    assert.equal(new Set(list).size, HOME_KINDS.length);
  });
});

describe("greetingPeriod", () => {
  it("splits the day", () => {
    assert.equal(greetingPeriod(4), "evening");
    assert.equal(greetingPeriod(5), "morning");
    assert.equal(greetingPeriod(11), "morning");
    assert.equal(greetingPeriod(12), "afternoon");
    assert.equal(greetingPeriod(17), "afternoon");
    assert.equal(greetingPeriod(18), "evening");
    assert.equal(greetingPeriod(23), "evening");
  });
});

describe("widgetsWithoutAccess", () => {
  const widgets = [
    { id: "a" },
    { id: "b", permission: "reports.finance" },
    { id: "c", permission: "marketing.view" },
  ];
  it("names the widgets in the layout whose permission is not held", () => {
    const holds = (p: string) => p === "marketing.view";
    assert.deepEqual(
      widgetsWithoutAccess([{ id: "a" }, { id: "b" }, { id: "c" }], widgets, holds),
      ["b"],
    );
  });
  it("ignores widgets not in the layout and ids the registry does not know", () => {
    assert.deepEqual(
      widgetsWithoutAccess([{ id: "a" }, { id: "zzz" }], widgets, () => false),
      [],
    );
  });
});

describe("needsYouRows", () => {
  const n = (id: string, createdAt: string, deadline: string | null = null, extra = {}) => ({
    id,
    createdAt,
    deadline,
    archivedAt: null,
    actedWith: null,
    ...extra,
  });
  it("puts the nearest deadline first, then the newest, and drops answered and filed items", () => {
    const items = [
      n("new", "2026-11-17T09:00:00Z"),
      n("late", "2026-11-10T09:00:00Z", "2026-11-16T00:00:00Z"),
      n("answered", "2026-11-17T10:00:00Z", null, { actedWith: "rsvp_going" }),
      n("filed", "2026-11-17T11:00:00Z", null, { archivedAt: "2026-11-17T12:00:00Z" }),
      n("old", "2026-11-12T09:00:00Z"),
    ];
    const { rows, more } = needsYouRows(items, 2);
    assert.deepEqual(
      rows.map((r) => r.id),
      ["late", "new"],
    );
    assert.equal(more, 1);
  });
  it("is empty when nothing waits", () => {
    assert.deepEqual(needsYouRows([], 3), { rows: [], more: 0 });
  });
});
