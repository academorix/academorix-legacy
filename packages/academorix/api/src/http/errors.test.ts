import { describe, expect, it } from "vitest";

import { ApiError, MaintenanceError, NotAvailableError, stableErrorCode } from "../errors";
import { APIError as EncoreAPIError, ErrCode } from "../generated/encore-client";
import { HttpApiError, isReportableError, toApiError } from "./errors";

describe("isReportableError", () => {
  it("reports server faults", () => {
    for (const code of ["internal", "data_loss", "unknown", "unimplemented"])
      expect(isReportableError(new HttpApiError("unavailable", "x", [], code, 500))).toBe(true);
  });

  it("reports an error that is not an ApiError (a bug)", () => {
    expect(isReportableError(new TypeError("x is undefined"))).toBe(true);
  });

  it("does not report answers the member can act on", () => {
    for (const [code, encore] of [
      ["permission_denied", "permission_denied"],
      ["not_found", "not_found"],
      ["invalid_argument", "invalid_argument"],
      ["failed_precondition", "already_exists"],
      ["aborted", "aborted"],
      ["resource_exhausted", "resource_exhausted"],
      ["unauthenticated", "unauthenticated"],
    ] as const)
      expect(isReportableError(new HttpApiError(code, "x", [], encore, 400))).toBe(false);
  });

  it("does not report an offline device, a cancelled request, maintenance or a switched-off service", () => {
    expect(
      isReportableError(new HttpApiError("unavailable", "Network error", [], "network", 0)),
    ).toBe(false);
    expect(isReportableError(new HttpApiError("unavailable", "x", [], "unavailable", 503))).toBe(
      false,
    );
    expect(isReportableError(Object.assign(new Error("x"), { name: "AbortError" }))).toBe(false);
    expect(isReportableError(new MaintenanceError(null))).toBe(false);
    expect(isReportableError(new NotAvailableError("Thing"))).toBe(false);
    expect(isReportableError(new ApiError("not_found", "x"))).toBe(false);
  });
});

describe("toApiError with a stable code", () => {
  it("keeps the message, leaves details empty and exposes the code", () => {
    const e = toApiError(
      new EncoreAPIError(400, {
        code: ErrCode.InvalidArgument,
        message: "name must be at most 120 characters",
        details: { fields: [{ field: "code", message: "invalid_input" }] },
      }),
    ) as HttpApiError;
    expect(e.message).toBe("name must be at most 120 characters");
    expect(e.details).toEqual([]);
    expect(e.errorCode).toBe("invalid_input");
  });

  it("keeps real field errors, including a real field named code", () => {
    const e = toApiError(
      new EncoreAPIError(400, {
        code: ErrCode.InvalidArgument,
        message: "x",
        details: {
          fields: [
            { field: "name", message: "too long" },
            { field: "code", message: "auth.twoFactor.invalid" },
            { field: "code", message: "invalid_input" },
          ],
        },
      }),
    ) as HttpApiError;
    expect(e.details.map((d) => d.field)).toEqual(["name", "code"]);
    expect(e.errorCode).toBe("invalid_input");
  });
});

describe("stableErrorCode (K1)", () => {
  it("reads the live client's code, and names a bare 429 the rate limit", () => {
    const coded = toApiError(
      new EncoreAPIError(403, {
        code: ErrCode.PermissionDenied,
        message: "missing permission: athletes.create",
        details: { fields: [{ field: "code", message: "missing_permission" }] },
      }),
    );
    expect(stableErrorCode(coded)).toBe("missing_permission");
    const limited = toApiError(
      new EncoreAPIError(429, {
        code: ErrCode.ResourceExhausted,
        message: "too many attempts; try again later",
      }),
    );
    expect(stableErrorCode(limited)).toBe("rate_limited");
  });

  it("is undefined without a code, for fixture errors and for anything that is not an ApiError", () => {
    const bare = toApiError(
      new EncoreAPIError(404, { code: ErrCode.NotFound, message: "athlete not found" }),
    );
    expect(stableErrorCode(bare)).toBeUndefined();
    expect(stableErrorCode(new ApiError("not_found", "x"))).toBeUndefined();
    expect(stableErrorCode(new Error("x"))).toBeUndefined();
    expect(stableErrorCode({ errorCode: "missing_permission" })).toBeUndefined();
  });
});
