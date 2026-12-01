import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { EMPTY_LAYOUT_OVERVIEW, type LayoutOverview } from "@academorix/domain";

import { buildRail } from "../../../platform/shell/rail/rail-model";
import {
  ARRANGE_HREF,
  DASHBOARDS_HREF,
  REPORTS_HREF,
  arrangeRoleHref,
  dashboardNameKey,
  fewestMoves,
  layoutSummary,
  movedPages,
  type LayoutTotals,
} from "../layout-overview-model";

const rail = buildRail({ canOpen: () => true });
const sections = rail.flatMap((l) => l.sections.map((s) => ({ label: l.id, ...s })));
// A section with three pages or more, and a rail label with two sections or more (from the real nav).
const big = sections.find((s) => s.pages.length >= 3);
const label = rail.find((l) => l.sections.length >= 2);

const role = (over: Partial<LayoutOverview["roles"][number]>) => ({
  role: "coach",
  hidden: 0,
  topbar: 0,
  sections: [],
  pages: {},
  ...over,
});

describe("fewestMoves", () => {
  it("is zero for the standard order and for ids it does not know", () => {
    assert.equal(fewestMoves(["a", "b", "c"], ["a", "b", "c"]), 0);
    assert.equal(fewestMoves(["a", "b", "c"], ["x", "a", "y"]), 0);
    assert.equal(fewestMoves(["a", "b", "c"], []), 0);
  });

  it("counts one page dragged to the top as one move, not a shift of the rest", () => {
    assert.equal(fewestMoves(["a", "b", "c", "d", "e"], ["e", "a", "b", "c", "d"]), 1);
    assert.equal(fewestMoves(["a", "b", "c", "d"], ["b", "a", "d", "c"]), 2);
    assert.equal(fewestMoves(["a", "b", "c"], ["c", "b", "a"]), 2);
  });
});

describe("movedPages", () => {
  it("is zero for a role that only hides pages", () => {
    assert.equal(movedPages(role({ hidden: 2 }), rail), 0);
  });

  it("counts a page moved inside its section", () => {
    assert.ok(big, "the nav has a section with three pages");
    const ids = big.pages.map((p) => p.id);
    const last = ids[ids.length - 1] ?? "";
    const reordered = [last, ...ids.slice(0, -1)];
    assert.equal(movedPages(role({ pages: { [big.id]: reordered } }), rail), 1);
  });

  it("counts a section moved inside its rail label", () => {
    assert.ok(label, "the nav has a label with two sections");
    const ids = label.sections.map((s) => s.id);
    const swapped = [ids[1] ?? "", ids[0] ?? "", ...ids.slice(2)];
    assert.equal(movedPages(role({ sections: swapped }), rail), 1);
  });
});

describe("layoutSummary", () => {
  it("says nothing changed for an academy on the standard console", () => {
    const s = layoutSummary(EMPTY_LAYOUT_OVERVIEW, 0, rail);
    assert.equal(s.changed, false);
    assert.deepEqual(s.rows, []);
    assert.deepEqual(s.totals, { views: 0, dashboards: 0, railItems: 0, widgets: 0 });
    assert.equal(s.lists, 0);
  });

  it("adds the shared saved reports to the views and counts Reports as one list", () => {
    const overview: LayoutOverview = {
      ...EMPTY_LAYOUT_OVERVIEW,
      views: 3,
      lists: [
        { table: "athletes", views: 2, hasDefault: true },
        { table: "invoices", views: 1, hasDefault: false },
      ],
    };
    const s = layoutSummary(overview, 4, rail);
    assert.equal(s.totals.views, 7);
    assert.equal(s.lists, 3);
    assert.equal(s.rows[0]?.kind, "academy");
    assert.equal(s.rows[0]?.href, REPORTS_HREF);
    assert.equal(layoutSummary(overview, 0, rail).lists, 2);
  });

  it("puts dashboards and widgets on the academy row and links it to the dashboards", () => {
    const overview: LayoutOverview = {
      ...EMPTY_LAYOUT_OVERVIEW,
      dashboards: [
        { id: "coach", widgets: 0 },
        { id: "overview", widgets: 5 },
      ],
      widgets: 5,
    };
    const s = layoutSummary(overview, 0, rail);
    assert.deepEqual(s.dashboardIds, ["coach", "overview"]);
    assert.equal(s.widgetDashboards, 1);
    assert.equal(s.totals.dashboards, 2);
    assert.equal(s.totals.widgets, 5);
    assert.equal(s.rows[0]?.href, DASHBOARDS_HREF);
  });

  it("gives each role a row with its hidden and moved pages, linked to its default", () => {
    assert.ok(big);
    const ids = big.pages.map((p) => p.id);
    const reordered = [ids[ids.length - 1] ?? "", ...ids.slice(0, -1)];
    const overview: LayoutOverview = {
      ...EMPTY_LAYOUT_OVERVIEW,
      roles: [
        role({ role: "admin", topbar: 2 }),
        role({ role: "coach", hidden: 2, pages: { [big.id]: reordered } }),
      ],
    };
    const s = layoutSummary(overview, 0, rail);
    assert.deepEqual(
      s.rows.map((r) => [r.id, r.railItems, r.hidden, r.moved, r.topbar, r.href]),
      [
        ["role:admin", 0, 0, 0, 2, arrangeRoleHref("admin")],
        ["role:coach", 3, 2, 1, 0, arrangeRoleHref("coach")],
      ],
    );
    assert.equal(s.totals.railItems, 3);
    assert.equal(s.hidden, 2);
    assert.equal(s.moved, 1);
    assert.equal(s.changed, true);
  });

  it("totals equal the sum of the rows", () => {
    const overview: LayoutOverview = {
      views: 2,
      lists: [{ table: "athletes", views: 2, hasDefault: false }],
      dashboards: [{ id: "overview", widgets: 4 }],
      widgets: 4,
      roles: [role({ role: "coach", hidden: 1 })],
    };
    const s = layoutSummary(overview, 1, rail);
    const keys: (keyof LayoutTotals)[] = ["views", "dashboards", "railItems", "widgets"];
    for (const k of keys)
      assert.equal(
        s.totals[k],
        s.rows.reduce((n, r) => n + r[k], 0),
      );
  });
});

describe("addresses and names", () => {
  it("keeps the Arrange drawer under the page and carries a role id only", () => {
    assert.equal(ARRANGE_HREF, "/settings/layout/arrange");
    assert.equal(arrangeRoleHref("front_desk"), "/settings/layout/arrange/front_desk");
  });

  it("names a role home by its kind and the development dashboard by its page", () => {
    assert.equal(dashboardNameKey("finance"), "console.home.kind.finance");
    assert.equal(dashboardNameKey("development"), "nav.item.development-overview");
    assert.equal(dashboardNameKey("custom"), "custom");
  });
});
