import { ApiError, NotAvailableError } from "@academorix/api";
import { describe, expect, it } from "vitest";

import { meClaimsView } from "@/src/components/staff/me-claims-model";

import { goalsSectionView } from "../goals-section-model";

// Verdict F41: an optional block never waits for ever, and never raises a false alert, when its
// module is off or the server refused the read. A real failure keeps the shared error state.

const idle = { data: undefined, isError: false, error: null, fetchStatus: "idle" };
const failed = (error: unknown) => ({
  data: undefined,
  isError: true,
  error,
  fetchStatus: "idle",
});

describe("goals section view", () => {
  it("draws nothing with the module off, even if the query never answers", () => {
    expect(goalsSectionView(false, idle, true)).toBe("hidden");
    expect(goalsSectionView(false, { ...idle, fetchStatus: "paused" }, false)).toBe("hidden");
  });

  it("shows the skeleton only while a read is on its way", () => {
    expect(goalsSectionView(true, { ...idle, fetchStatus: "fetching" }, true)).toBe("loading");
  });

  it("shows the goals when they arrive", () => {
    expect(goalsSectionView(true, { ...idle, data: {} }, true)).toBe("ready");
  });

  it("hides on a switched-off service, a refusal or a missing record", () => {
    expect(
      goalsSectionView(true, failed(new NotAvailableError("Goals", "development")), true),
    ).toBe("hidden");
    expect(goalsSectionView(true, failed(new ApiError("permission_denied", "no")), true)).toBe(
      "hidden",
    );
    expect(goalsSectionView(true, failed(new ApiError("not_found", "gone")), true)).toBe("hidden");
  });

  it("keeps a real failure as the error state with Try again", () => {
    expect(goalsSectionView(true, failed(new ApiError("unavailable", "down")), true)).toBe("error");
    expect(goalsSectionView(true, failed(new Error("Network request failed")), true)).toBe("error");
    expect(goalsSectionView(true, idle, false)).toBe("error");
  });
});

describe("staff claims card view", () => {
  const q = (o: { data?: unknown; isError?: boolean; error?: unknown }) => ({
    data: o.data,
    isError: o.isError ?? false,
    error: o.error ?? null,
  });

  it("is hidden outside the own-claims scope, whatever the query says", () => {
    expect(meClaimsView("hidden", q({ isError: true, error: new Error("x") }), true)).toBe(
      "hidden",
    );
  });

  it("draws nothing while loading, and the claims once they arrive", () => {
    expect(meClaimsView("own", q({}), true)).toBe("pending");
    expect(meClaimsView("own", q({ data: [] }), true)).toBe("ready");
  });

  it("hides when the module is switched off or the read is refused", () => {
    expect(meClaimsView("own", q({ isError: true, error: new NotAvailableError("x") }), true)).toBe(
      "hidden",
    );
    expect(
      meClaimsView(
        "own",
        q({ isError: true, error: new ApiError("permission_denied", "no") }),
        true,
      ),
    ).toBe("hidden");
    expect(
      meClaimsView("own", q({ isError: true, error: new ApiError("not_found", "gone") }), true),
    ).toBe("hidden");
  });

  it("keeps a network or server failure as the notice with retry", () => {
    expect(
      meClaimsView("own", q({ isError: true, error: new ApiError("unavailable", "down") }), true),
    ).toBe("error");
    expect(meClaimsView("own", q({ isError: true, error: new Error("boom") }), false)).toBe(
      "error",
    );
  });
});
