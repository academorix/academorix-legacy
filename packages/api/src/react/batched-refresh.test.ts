import { describe, expect, it, vi } from "vitest";

import { batchedRefresh } from "./batched-refresh";

describe("batchedRefresh", () => {
  it("refreshes each key once for any number of writes in a tick", async () => {
    const invalidateQueries = vi.fn();
    const refresh = batchedRefresh({ invalidateQueries }, ["admin", "tenant", "data"]);
    for (let i = 0; i < 5; i++) refresh();
    await Promise.resolve();
    expect(invalidateQueries).toHaveBeenCalledTimes(3);
    refresh();
    await Promise.resolve();
    expect(invalidateQueries).toHaveBeenCalledTimes(6);
  });
});
