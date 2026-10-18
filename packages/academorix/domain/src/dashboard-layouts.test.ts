import { describe, expect, it } from "vitest";

import {
  EMPTY_DASHBOARD_LAYOUTS,
  resolveDashboardLayout,
  validateDashboardLayouts,
  withDashboardLayout,
} from "./dashboard-layouts";

const kpis = { id: "academy.kpis", span: 3 as const };
const today = { id: "academy.today", span: 1 as const };

describe("validateDashboardLayouts", () => {
  it("accepts the empty value and a dashboard", () => {
    expect(validateDashboardLayouts(EMPTY_DASHBOARD_LAYOUTS)).toBeNull();
    expect(
      validateDashboardLayouts({ v: 1, dashboards: { overview: { widgets: [kpis, today] } } }),
    ).toBeNull();
  });

  it("rejects bad versions, spans, ids, repeats and extra fields", () => {
    expect(validateDashboardLayouts({ v: 2, dashboards: {} })).not.toBeNull();
    const one = (w: unknown) =>
      validateDashboardLayouts({ v: 1, dashboards: { o: { widgets: [w] } } });
    expect(one({ id: "a", span: 4 })).toMatch(/invalid widget/);
    expect(one({ id: "Bad Id", span: 1 })).toMatch(/invalid widget/);
    expect(
      validateDashboardLayouts({ v: 1, dashboards: { o: { widgets: [kpis, kpis] } } }),
    ).toMatch(/repeats/);
    expect(
      validateDashboardLayouts({ v: 1, dashboards: { o: { widgets: [], extra: 1 } } }),
    ).not.toBeNull();
  });
});

describe("resolveDashboardLayout", () => {
  const all = new Set([kpis.id, today.id]);

  it("prefers the member's layout, then the academy's, then the coded default", () => {
    const mine = withDashboardLayout(null, "overview", [today]);
    const academy = withDashboardLayout(null, "overview", [kpis]);
    expect(resolveDashboardLayout([mine, academy], "overview", all, [kpis, today])).toEqual([
      today,
    ]);
    expect(resolveDashboardLayout([EMPTY_DASHBOARD_LAYOUTS, academy], "overview", all, [])).toEqual(
      [kpis],
    );
    expect(resolveDashboardLayout([null, "junk"], "overview", all, [kpis])).toEqual([kpis]);
  });

  it("drops widgets the caller may not see or the registry no longer has", () => {
    const stored = withDashboardLayout(null, "overview", [kpis, { id: "gone", span: 1 }, today]);
    expect(resolveDashboardLayout([stored], "overview", new Set([today.id]), [])).toEqual([today]);
  });
});

describe("withDashboardLayout", () => {
  it("sets one dashboard and keeps the others; null removes it", () => {
    const a = withDashboardLayout(EMPTY_DASHBOARD_LAYOUTS, "overview", [kpis]);
    const b = withDashboardLayout(a, "finance", [today]);
    expect(Object.keys(b.dashboards)).toEqual(["overview", "finance"]);
    expect(withDashboardLayout(b, "overview", null).dashboards).toEqual({
      finance: { widgets: [today] },
    });
  });
});
