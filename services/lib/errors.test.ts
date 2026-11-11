import { ERROR_CODES, errorCodeOf, InvalidInputError, parseIsoDate } from "@academorix/domain";
import { APIError } from "encore.dev/api";
import { describe, expect, it } from "vitest";

import { coded, toApiError, withCode } from "./errors";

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

describe("stable codes", () => {
  it("withCode keeps status and message and adds the code, keeping other details", () => {
    const e = coded.notFound("audit_event_not_found", "audit event not found");
    expect(e.code).toBe("not_found");
    expect(e.message).toBe("audit event not found");
    expect(errorCodeOf(e.details)).toBe("audit_event_not_found");
    const merged = withCode(
      APIError.failedPrecondition("x").withDetails({ retryAfter: 3 }),
      "no_active_tenant",
    );
    expect(merged.details).toMatchObject({ retryAfter: 3 });
    expect(errorCodeOf(merged.details)).toBe("no_active_tenant");
  });

  it("library errors map to coded invalid_argument", () => {
    for (const [e, c] of [
      [new InvalidInputError("bad"), "invalid_input"],
      [new Error("Invalid cursor"), "invalid_cursor"],
      [new RangeError("Invalid time value"), "invalid_date"],
    ] as const)
      expect(errorCodeOf((toApiError(e) as APIError).details)).toBe(c);
  });

  it("the catalogue has no duplicates and only snake_case", () => {
    expect(new Set(ERROR_CODES).size).toBe(ERROR_CODES.length);
    for (const c of ERROR_CODES) expect(c).toMatch(/^[a-z][a-z0-9_]*$/);
  });
});
