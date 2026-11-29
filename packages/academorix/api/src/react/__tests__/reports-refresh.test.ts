import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { REPORTS_REFRESH_DELAYS_MS, refreshReportsAfterMoney } from "../reports-refresh";

/*
 * ACA-1917: a cash payment must move the collected figure. The reports read is refreshed at once and again
 * after the projection has had time to catch up.
 */
describe("refreshReportsAfterMoney", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("refreshes the reports at once and again after 3 s and 10 s", () => {
    const invalidateQueries = vi.fn();
    refreshReportsAfterMoney({ invalidateQueries });
    expect(invalidateQueries).toHaveBeenCalledTimes(1);
    expect(invalidateQueries).toHaveBeenLastCalledWith({ queryKey: ["reports"] });
    vi.advanceTimersByTime(2_999);
    expect(invalidateQueries).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(invalidateQueries).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(7_000);
    expect(invalidateQueries).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(60_000);
    expect(invalidateQueries).toHaveBeenCalledTimes(3);
  });

  it("only ever touches the reports roots", () => {
    const invalidateQueries = vi.fn();
    refreshReportsAfterMoney({ invalidateQueries });
    vi.runAllTimers();
    for (const [arg] of invalidateQueries.mock.calls)
      expect((arg as { queryKey: string[] }).queryKey).toEqual(["reports"]);
  });

  it("the cancel function stops the pending looks", () => {
    const invalidateQueries = vi.fn();
    const cancel = refreshReportsAfterMoney({ invalidateQueries });
    cancel();
    vi.runAllTimers();
    expect(invalidateQueries).toHaveBeenCalledTimes(1);
  });

  it("takes its own delays, and the defaults are 3 s then 10 s", () => {
    expect(REPORTS_REFRESH_DELAYS_MS).toEqual([3_000, 10_000]);
    const invalidateQueries = vi.fn();
    refreshReportsAfterMoney({ invalidateQueries }, [500]);
    vi.advanceTimersByTime(500);
    expect(invalidateQueries).toHaveBeenCalledTimes(2);
  });
});
