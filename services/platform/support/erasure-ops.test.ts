import { describe, expect, it } from "vitest";

import { exitDeadlineOf } from "./erasure-ops";

/* The operator's exit erasure (ACA-2110): the clause 9.3 deadline shown back to the operator. */
describe("exitDeadlineOf", () => {
  it("is 90 days after the agreement ended", () => {
    expect(exitDeadlineOf("2027-03-14")).toBe("2027-06-12T00:00:00.000Z");
  });
  it("is null without a valid date", () => {
    expect(exitDeadlineOf(null)).toBeNull();
    expect(exitDeadlineOf(undefined)).toBeNull();
    expect(exitDeadlineOf("not a date")).toBeNull();
  });
});
