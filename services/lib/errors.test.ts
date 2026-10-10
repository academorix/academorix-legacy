import { InvalidInputError, parseIsoDate } from "@academorix/domain";
import { APIError } from "encore.dev/api";
import { describe, expect, it } from "vitest";

import { toApiError } from "./errors";

describe("toApiError", () => {
  it("turns unparseable input into invalid_argument, not a 500", () => {
    for (const e of [
      new InvalidInputError("bad"),
      new Error("Invalid audit cursor"),
      new Error("Invalid cursor"),
      new RangeError("Invalid time value"),
    ])
      expect((toApiError(e) as APIError).code).toBe("invalid_argument");
    let thrown: unknown;
    try {
      parseIsoDate("later");
    } catch (e) {
      thrown = e;
    }
    expect((toApiError(thrown) as APIError).code).toBe("invalid_argument");
  });
});
