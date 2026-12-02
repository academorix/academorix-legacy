import { describe, expect, it } from "vitest";

import { EMPTY_CONSOLE_LAYOUT, EMPTY_CONSOLE_LAYOUT_ROLE_DEFAULTS } from "../../ui/console-layout";
import { EMPTY_DASHBOARD_LAYOUTS } from "../../ui/dashboard-layouts";
import { EMPTY_LAYOUT_OVERVIEW, summariseLayout } from "../layout-overview";
import { EMPTY_SHARED_TABLE_VIEWS } from "../../ui/table-layouts";

const view = (id: string) => ({ id, label: `View ${id}`, filters: { status: "active" } });

const sharedViews = {
  v: 1,
  tables: {
    invoices: { views: [view("due")] },
    athletes: { views: [view("u12"), view("u14")], defaultViewId: "u12" },
    leads: { views: [] },
  },
};

const dashboards = {
  v: 1,
  dashboards: {
    overview: {
      widgets: [
        { id: "academy.kpis", span: 3 },
        { id: "academy.today", span: 1, config: { period: "8" } },
      ],
    },
    coach: { widgets: [{ id: "coach.byTeam", span: 2 }] },
  },
};

const roleDefaults = {
  v: 1,
  roles: {
    coach: {
      ...EMPTY_CONSOLE_LAYOUT,
      sections: ["schedule", "people"],
      pages: { people: ["families", "athletes"] },
      hidden: ["visitors", "invoices"],
      topbar: ["search"],
    },
    admin: { ...EMPTY_CONSOLE_LAYOUT, hidden: ["visitors"] },
    // Saved, then emptied: not a change.
    finance: EMPTY_CONSOLE_LAYOUT,
  },
};

describe("summariseLayout", () => {
  it("counts nothing for the built-in defaults and for values never set", () => {
    expect(
      summariseLayout({
        sharedViews: EMPTY_SHARED_TABLE_VIEWS,
        dashboards: EMPTY_DASHBOARD_LAYOUTS,
        roleDefaults: EMPTY_CONSOLE_LAYOUT_ROLE_DEFAULTS,
      }),
    ).toEqual(EMPTY_LAYOUT_OVERVIEW);
    expect(
      summariseLayout({ sharedViews: undefined, dashboards: undefined, roleDefaults: undefined }),
    ).toEqual(EMPTY_LAYOUT_OVERVIEW);
  });

  it("counts shared views per list, sorted by list, and skips a list with none", () => {
    const o = summariseLayout({ sharedViews, dashboards: undefined, roleDefaults: undefined });
    expect(o.views).toBe(3);
    expect(o.lists).toEqual([
      { table: "athletes", views: 2, hasDefault: true },
      { table: "invoices", views: 1, hasDefault: false },
    ]);
  });

  it("counts customised dashboards and their widgets", () => {
    const o = summariseLayout({ sharedViews: undefined, dashboards, roleDefaults: undefined });
    expect(o.dashboards).toEqual([
      { id: "coach", widgets: 1 },
      { id: "overview", widgets: 2 },
    ]);
    expect(o.widgets).toBe(3);
  });

  it("answers each role's hidden pages, top bar places and saved order, skipping an empty one", () => {
    const o = summariseLayout({ sharedViews: undefined, dashboards: undefined, roleDefaults });
    expect(o.roles).toEqual([
      { role: "admin", hidden: 1, topbar: 0, sections: [], pages: {} },
      {
        role: "coach",
        hidden: 2,
        topbar: 1,
        sections: ["schedule", "people"],
        pages: { people: ["families", "athletes"] },
      },
    ]);
  });

  it("never carries a view's label or filters", () => {
    const o = summariseLayout({ sharedViews, dashboards, roleDefaults });
    const text = JSON.stringify(o);
    expect(text).not.toContain("View u12");
    expect(text).not.toContain("active");
  });

  it("treats a value that fails its validator as nothing changed", () => {
    const o = summariseLayout({
      sharedViews: { v: 2, tables: {} },
      dashboards: { v: 1, dashboards: { bad: { widgets: "x" } } },
      roleDefaults: { v: 1, roles: { coach: { v: 1, hidden: "visitors" } } },
    });
    expect(o).toEqual(EMPTY_LAYOUT_OVERVIEW);
  });

  it("does not share arrays with the stored value", () => {
    const o = summariseLayout({ sharedViews: undefined, dashboards: undefined, roleDefaults });
    o.roles[1]?.sections.push("money");
    expect(roleDefaults.roles.coach.sections).toEqual(["schedule", "people"]);
  });
});
