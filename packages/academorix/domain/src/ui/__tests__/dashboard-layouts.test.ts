import { describe, expect, it } from "vitest";

import {
  EMPTY_DASHBOARD_LAYOUTS,
  resolveDashboardLayout,
  resolveWidgetConfig,
  validateDashboardLayouts,
  withDashboardLayout,
} from "../dashboard-layouts";

const kpis = { id: "academy.kpis", span: 3 as const };
const today = { id: "academy.today", span: 1 as const };

describe("validateDashboardLayouts", () => {
  it("accepts the empty value and a dashboard", () => {
    expect(validateDashboardLayouts(EMPTY_DASHBOARD_LAYOUTS)).toBeNull();
    expect(
      validateDashboardLayouts({ v: 1, dashboards: { overview: { widgets: [kpis, today] } } }),
    ).toBeNull();
  });

  it("accepts the console's camelCase registry ids (ACA-2130)", () => {
    const one = (id: string) =>
      validateDashboardLayouts({ v: 1, dashboards: { overview: { widgets: [{ id, span: 3 }] } } });
    for (const id of ["academy.sessionFill", "coach.byTeam", "finance.creditForecast"]) {
      expect(one(id)).toBeNull();
    }
    expect(one("academy session")).toMatch(/invalid widget/);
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

describe("widget config", () => {
  const trend = { id: "academy.attendance", span: 2 as const, config: { period: "8" } };

  it("accepts a config of ids and rejects bad keys, values and sizes", () => {
    const one = (w: unknown) =>
      validateDashboardLayouts({ v: 1, dashboards: { o: { widgets: [w] } } });
    expect(one(trend)).toBeNull();
    expect(one({ ...trend, config: { period: 8 } })).toMatch(/invalid config/);
    expect(one({ ...trend, config: { "Bad Key": "8" } })).toMatch(/invalid config/);
    expect(one({ ...trend, config: [] })).toMatch(/invalid config/);
    const many = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`k${i}`, "a"]));
    expect(one({ ...trend, config: many })).toMatch(/invalid config/);
  });

  it("keeps config through a save and drops an empty one", () => {
    const v = withDashboardLayout(null, "overview", [trend, { ...today, config: {} }]);
    expect(v.dashboards.overview?.widgets).toEqual([trend, today]);
    expect(validateDashboardLayouts(v)).toBeNull();
  });

  it("resolves stored choices, falling back to the default for unknown ones", () => {
    const period = {
      key: "period",
      default: "12",
      choices: [{ id: "4" }, { id: "8" }, { id: "12" }],
    };
    expect(resolveWidgetConfig({ period: "8" }, [period])).toEqual({ period: "8" });
    expect(resolveWidgetConfig({ period: "52", other: "x" }, [period])).toEqual({ period: "12" });
    expect(resolveWidgetConfig(undefined, [period])).toEqual({ period: "12" });
    expect(resolveWidgetConfig({ period: "8" }, [])).toEqual({});
  });
});
