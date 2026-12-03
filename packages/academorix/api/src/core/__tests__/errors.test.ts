import { ERROR_CODE_SHAPE, ERROR_CODES, errorCodeOf, stableCodeIn } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  ApiError,
  MaintenanceError,
  NotAvailableError,
  nextStepOf,
  restrictedLeadsOf,
  stableErrorCode,
} from "../errors";
import { APIError as EncoreAPIError, ErrCode } from "../generated/encore-client";
import { HttpApiError, isReportableError, toApiError } from "../http/errors";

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

  it("drops a code newer than this build's list by its shape, and keeps the server's message", () => {
    const e = toApiError(
      new EncoreAPIError(400, {
        code: ErrCode.InvalidArgument,
        message: "Choose a date after the term starts",
        details: { fields: [{ field: "code", message: "people_term_not_started_yet_v9" }] },
      }),
    ) as HttpApiError;
    expect(e.details).toEqual([]);
    expect(e.message).toBe("Choose a date after the term starts");
    // Kept by its shape (the client bundles no catalogue): unknown to this build, it has no
    // `error.code.<code>` copy, so a screen shows the server's message.
    expect(e.errorCode).toBe("people_term_not_started_yet_v9");
  });

  it("reads the code without the catalogue, and only a code-shaped message", () => {
    expect(stableCodeIn({ fields: [{ field: "code", message: "invalid_input" }] })).toBe(
      "invalid_input",
    );
    expect(stableCodeIn([{ field: "code", message: "wait" }])).toBeUndefined();
    expect(stableCodeIn({ fields: [{ field: "name", message: "invalid_input" }] })).toBeUndefined();
    expect(stableCodeIn(null)).toBeUndefined();
    // The catalogue reader still refuses a code it does not list.
    expect(errorCodeOf({ fields: [{ field: "code", message: "people_term_v9_x" }] })).toBe(
      undefined,
    );
  });

  it("keeps the real `code` fields the services send (reply-to, discount code)", () => {
    const real = ["wait", "format", "expired", "mismatch", "3–20 letters, digits or dashes"];
    const e = toApiError(
      new EncoreAPIError(400, {
        code: ErrCode.InvalidArgument,
        message: "x",
        details: { fields: real.map((message) => ({ field: "code", message })) },
      }),
    ) as HttpApiError;
    expect(e.details.map((d) => d.message)).toEqual(real);
  });

  it("every stable code has the shape the client recognises", () => {
    expect(ERROR_CODES.filter((c) => !ERROR_CODE_SHAPE.test(c))).toEqual([]);
    for (const m of ["wait", "auth.twoFactor.invalid", "Code", "a_", "_a", "A_B"])
      expect(ERROR_CODE_SHAPE.test(m)).toBe(false);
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

describe("nextStepOf (ACA-2926)", () => {
  it("reads the server's next step from a refused give, keeping its code", () => {
    const refused = toApiError(
      new EncoreAPIError(403, {
        code: ErrCode.PermissionDenied,
        message: "Only the safeguarding lead can give this access",
        details: {
          fields: [{ field: "code", message: "iam_you_cannot_give" }],
          nextStep: "name_safeguarding_lead",
        },
      }),
    );
    expect(stableErrorCode(refused)).toBe("iam_you_cannot_give");
    expect(nextStepOf(refused)).toBe("name_safeguarding_lead");
  });

  it("is undefined without one, for an unknown step and for anything that is not an ApiError", () => {
    const plain = toApiError(
      new EncoreAPIError(403, {
        code: ErrCode.PermissionDenied,
        message: "you can't give x",
        details: { fields: [{ field: "code", message: "iam_you_cannot_give" }] },
      }),
    );
    const other = toApiError(
      new EncoreAPIError(403, {
        code: ErrCode.PermissionDenied,
        message: "x",
        details: { nextStep: "somewhere_else" },
      }),
    );
    expect(nextStepOf(plain)).toBeUndefined();
    expect(nextStepOf(other)).toBeUndefined();
    expect(nextStepOf(new ApiError("not_found", "x"))).toBeUndefined();
    expect(nextStepOf(new Error("x"))).toBeUndefined();
  });
});

describe("restrictedLeadsOf (ACA-3192)", () => {
  const refusal = (details: Record<string, unknown>) =>
    toApiError(
      new EncoreAPIError(403, {
        code: ErrCode.PermissionDenied,
        message:
          "Restricted: only the Designated Safeguarding Lead and people they add can open the case log",
        details: {
          fields: [
            { field: "code", message: "safety_restricted_only_designated_safeguarding_lead" },
          ],
          ...details,
        },
      }),
    );

  it("reads the lead names the server put on a restricted case log", () => {
    const e = refusal({ leadNames: ["Dana Lead", "Uma Branch"] });
    expect(stableErrorCode(e)).toBe("safety_restricted_only_designated_safeguarding_lead");
    expect(restrictedLeadsOf(e)).toEqual(["Dana Lead", "Uma Branch"]);
  });

  it("keeps strings only and answers none when the refusal carries none", () => {
    expect(restrictedLeadsOf(refusal({ leadNames: ["Dana Lead", 7, "", null] }))).toEqual([
      "Dana Lead",
    ]);
    expect(restrictedLeadsOf(refusal({}))).toEqual([]);
    expect(restrictedLeadsOf(refusal({ leadNames: "Dana Lead" }))).toEqual([]);
  });

  it("answers none for any other error", () => {
    expect(restrictedLeadsOf(new ApiError("permission_denied", "x"))).toEqual([]);
    expect(restrictedLeadsOf(new ApiError("not_found", "x"))).toEqual([]);
    expect(restrictedLeadsOf(new Error("x"))).toEqual([]);
  });
});
