import { describe, expect, it } from "vitest";

import { queryView } from "./query-view";

const base = { data: undefined, isError: false, error: null, fetchStatus: "fetching" };

describe("queryView", () => {
  it("shows data whenever it exists, even offline or after an error", () => {
    expect(queryView({ ...base, data: [] }, false)).toBe("data");
    expect(queryView({ ...base, data: 0, isError: true, error: new Error("x") }, true)).toBe(
      "data",
    );
  });

  it("loads while online and fetching", () => {
    expect(queryView(base, true)).toBe("loading");
  });

  it("shows offline instead of an endless skeleton for a paused or offline fetch", () => {
    expect(queryView({ ...base, fetchStatus: "paused" }, true)).toBe("offline");
    expect(queryView(base, false)).toBe("offline");
  });

  it("separates an offline failure from a server error", () => {
    const failed = { ...base, isError: true, error: new Error("Network request failed") };
    expect(queryView(failed, false)).toBe("offline");
    expect(queryView(failed, true)).toBe("error");
  });
});
