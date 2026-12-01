import { describe, expect, it } from "vitest";

import { allAllowed, allowed } from "../allowed";

describe("allowed", () => {
  it("keeps the reason only while it is refused", () => {
    expect(allowed(true, "Your role can't do this")).toEqual({ can: true, reason: "" });
    expect(allowed(false, "Your role can't do this")).toEqual({
      can: false,
      reason: "Your role can't do this",
    });
  });
});

describe("allAllowed", () => {
  it("is allowed when every gate is", () => {
    expect(allAllowed([allowed(true, "a"), allowed(true, "b")])).toEqual({ can: true, reason: "" });
    expect(allAllowed([])).toEqual({ can: true, reason: "" });
  });

  it("gives the first refused gate's reason", () => {
    expect(allAllowed([allowed(true, "a"), allowed(false, "b"), allowed(false, "c")])).toEqual({
      can: false,
      reason: "b",
    });
  });
});
