import { ApiError } from "@academorix/api";
import { InvalidInputError } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { firstPending, queryView } from "./query-view";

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

describe("queryView errors a retry can't fix", () => {
  const failed = (error: unknown) => ({ ...base, isError: true, error });

  it("shows not found for a bad id or key, from the client or the server", () => {
    expect(queryView(failed(new InvalidInputError("Expected a event id")), true)).toBe("notFound");
    expect(queryView(failed(new ApiError("invalid_argument", "not a form key")), true)).toBe(
      "notFound",
    );
  });

  it("shows the role state for a permission denial", () => {
    expect(queryView(failed(new ApiError("permission_denied", "staff only")), true)).toBe(
      "forbidden",
    );
  });
});

describe("firstPending", () => {
  it("reports the first query still without data", () => {
    const a = { ...base, data: 1 };
    const b = { ...base, isError: true, error: new Error("x") };
    expect(firstPending([a, b, base])).toBe(b);
  });

  it("falls back to the first query once all have data", () => {
    const a = { ...base, data: 1 };
    expect(firstPending([a, { ...base, data: 2 }])).toBe(a);
  });
});
