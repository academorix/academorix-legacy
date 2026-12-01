import { describe, expect, it } from "vitest";

import { kpiTrend } from "../kpi-trend.function";

describe("kpiTrend", () => {
  it("is null when there is nothing to compare", () => {
    expect(kpiTrend(null)).toBeNull();
    expect(kpiTrend(Number.NaN)).toBeNull();
  });

  it("signs and rounds the delta and picks the direction", () => {
    expect(kpiTrend(3.4)).toEqual({ direction: "up", delta: "+3" });
    expect(kpiTrend(-2)).toEqual({ direction: "down", delta: "-2" });
    expect(kpiTrend(0.2)).toEqual({ direction: "neutral", delta: "0" });
  });
});
