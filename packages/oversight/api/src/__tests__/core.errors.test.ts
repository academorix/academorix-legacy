import { describe, expect, it } from "vitest";

import {
  ApiError,
  apiErrorFromWire,
  CancelledError,
  errorToWire,
  isApiError,
  isCancelled,
  isNetworkError,
  isNotAvailable,
  isReauthRequired,
  isRetryableError,
  NetworkError,
  networkError,
  NotAvailableError,
  reauthPurpose,
} from "../index";

/*
 * The error wire format (apps/academorix/docs/src/internal/specs/oversight-api.md, "Wire protocol"): the platform's own, Encore's
 * error JSON `{ code, message, details }` with the stable code in `details.fields`, and the network
 * failure and the cancellation each have one typed shape every screen and the retry policy agree on.
 */

const headers = (h: Record<string, string> = {}) => ({
  get: (name: string) =>
    Object.entries(h).find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1] ?? null,
});

/** A body as the platform sends it. */
const body = (code: string, message = "Words.", details: unknown = null) => ({
  code,
  message,
  details,
});
/** `details` with a stable code, the way `services/platform/service-kit/errors.ts` `withCode` makes it. */
const coded = (stable: string, extra: Record<string, unknown> = {}) => ({
  fields: [{ field: "code", message: stable }],
  ...extra,
});

describe("apiErrorFromWire: the platform's body decides the family", () => {
  const cases: [string, ApiError["code"]][] = [
    ["unauthenticated", "unauthenticated"],
    ["permission_denied", "permission_denied"],
    ["not_found", "not_found"],
    ["invalid_argument", "invalid_argument"],
    ["out_of_range", "invalid_argument"],
    ["failed_precondition", "failed_precondition"],
    ["already_exists", "failed_precondition"],
    ["aborted", "aborted"],
    ["resource_exhausted", "resource_exhausted"],
    ["unavailable", "unavailable"],
    ["internal", "unavailable"],
    ["deadline_exceeded", "unavailable"],
    ["data_loss", "unavailable"],
  ];
  it.each(cases)("Encore's %s is %s", (encore, family) => {
    const e = apiErrorFromWire(500, body(encore, "Words."), headers());
    expect(e).toBeInstanceOf(ApiError);
    expect(e.code).toBe(family);
    expect(e.message).toBe("Words.");
  });

  it("reads failed_precondition and invalid_argument apart though both are a 400", () => {
    expect(apiErrorFromWire(400, body("failed_precondition"), headers()).code).toBe(
      "failed_precondition",
    );
    expect(apiErrorFromWire(400, body("invalid_argument"), headers()).code).toBe(
      "invalid_argument",
    );
  });

  it("reads a stale revision (aborted, 409) apart from a failed precondition", () => {
    const stale = apiErrorFromWire(
      409,
      body("aborted", "Stale.", coded("oversight_stale_revision")),
      headers(),
    );
    expect(stale.code).toBe("aborted");
    expect(stale.reason).toBe("stale_revision");
    const pre = apiErrorFromWire(
      400,
      body("failed_precondition", "Wrong.", coded("oversight_same_approver")),
      headers(),
    );
    expect(pre.code).toBe("failed_precondition");
    expect(pre.reason).toBe("same_approver");
  });
});

describe("apiErrorFromWire: the status, when the body is not the platform's", () => {
  const cases: [number, string][] = [
    [401, "unauthenticated"],
    [403, "permission_denied"],
    [404, "not_found"],
    [400, "invalid_argument"],
    [422, "invalid_argument"],
    [409, "aborted"],
    [412, "failed_precondition"],
    [429, "resource_exhausted"],
    [502, "unavailable"],
    [503, "unavailable"],
    [504, "unavailable"],
    [500, "unavailable"],
  ];
  it.each(cases)("%i is %s", (status, code) => {
    for (const nothing of [undefined, null, "<html>Gateway</html>", { message: "x" }]) {
      const e = apiErrorFromWire(status, nothing, headers());
      expect(e).toBeInstanceOf(ApiError);
      expect(e.code).toBe(code);
      expect(e.message.length).toBeGreaterThan(0);
      expect(e.details).toEqual([]);
      expect(e.reason).toBeUndefined();
    }
  });

  it("does not take the old envelope for the platform's body", () => {
    const e = apiErrorFromWire(403, { error: { code: "not_found", message: "x" } }, headers());
    expect(e.code).toBe("permission_denied");
    expect(e.message).not.toBe("x");
  });
});

describe("apiErrorFromWire: details", () => {
  it("keeps the field errors, the request id and the stable code as reason", () => {
    const e = apiErrorFromWire(
      400,
      body("invalid_argument", "Check the form.", {
        fields: [
          { field: "grounds", message: "Remove the name.", code: "oversight_person_in_text" },
          { field: "owner", message: "Choose an owner." },
          { field: "code", message: "oversight_person_in_text" },
        ],
        requestId: "req_1",
      }),
      headers(),
    );
    expect(e.reason).toBe("person_in_text");
    expect(e.errorCode).toBe("oversight_person_in_text");
    expect(e.requestId).toBe("req_1");
    // The stable code is not a field error; a field's own reason comes back as its reason.
    expect(e.details).toEqual([
      { field: "grounds", message: "Remove the name.", reason: "person_in_text" },
      { field: "owner", message: "Choose an owner." },
    ]);
  });

  it("keeps a platform code it has no reason for, and a code newer than this build", () => {
    const own = apiErrorFromWire(
      401,
      body("unauthenticated", "x", coded("sign_in_required")),
      headers(),
    );
    expect(own.errorCode).toBe("sign_in_required");
    expect(own.reason).toBeUndefined();
    const newer = apiErrorFromWire(
      400,
      body("failed_precondition", "x", coded("something_new_here")),
      headers(),
    );
    expect(newer.errorCode).toBe("something_new_here");
    expect(newer.reason).toBeUndefined();
  });

  it("reads reauth_required from the platform's step-up code", () => {
    const e = apiErrorFromWire(
      403,
      body("permission_denied", "Sign in again.", {
        fields: [
          { field: "purpose", message: "approval" },
          { field: "code", message: "step_up_required" },
        ],
      }),
      headers(),
    );
    expect(e.code).toBe("permission_denied");
    expect(e.reason).toBe("reauth_required");
    expect(isReauthRequired(e)).toBe(true);
    expect(reauthPurpose(e)).toBe("approval");
  });

  it("does not mistake a form field called code for the stable code", () => {
    const e = apiErrorFromWire(
      400,
      body("invalid_argument", "x", { fields: [{ field: "code", message: "Too short." }] }),
      headers(),
    );
    expect(e.errorCode).toBeUndefined();
    expect(e.details).toEqual([{ field: "code", message: "Too short." }]);
  });

  it("drops entries that are not a field and a message, and tolerates a details that is not an object", () => {
    const e = apiErrorFromWire(
      400,
      body("invalid_argument", "x", {
        fields: [{ field: 1, message: "x" }, null, { field: "a", message: "b" }, "c"],
      }),
      headers(),
    );
    expect(e.details).toEqual([{ field: "a", message: "b" }]);
    expect(apiErrorFromWire(400, body("invalid_argument", "x", "oops"), headers()).details).toEqual(
      [],
    );
    expect(apiErrorFromWire(400, body("invalid_argument", "x", []), headers()).details).toEqual([]);
  });

  it("keeps an uploaded table's row and column", () => {
    const e = apiErrorFromWire(
      400,
      body("invalid_argument", "x", {
        fields: [
          { field: "csv", message: "Bad.", row: 3, column: "girls", code: "oversight_bad_header" },
        ],
      }),
      headers(),
    );
    expect(e.details).toEqual([
      { field: "csv", message: "Bad.", reason: "bad_header", row: 3, column: "girls" },
    ]);
  });

  it("falls back to the X-Request-Id header, and the body's id wins when both are sent", () => {
    expect(
      apiErrorFromWire(500, body("internal"), headers({ "X-Request-Id": "req_h" })).requestId,
    ).toBe("req_h");
    expect(
      apiErrorFromWire(
        500,
        body("internal", "x", { requestId: "req_b" }),
        headers({ "x-request-id": "req_h" }),
      ).requestId,
    ).toBe("req_b");
    expect(apiErrorFromWire(500, body("internal"), headers()).requestId).toBeUndefined();
  });
});

describe("apiErrorFromWire: how long to wait", () => {
  it("reads the platform's details.retryAfter, which wins over the header", () => {
    expect(
      apiErrorFromWire(
        429,
        body("resource_exhausted", "x", coded("rate_limited", { retryAfter: 42 })),
        headers({ "Retry-After": "30" }),
      ).retryAfterSeconds,
    ).toBe(42);
  });

  it("reads delta-seconds from Retry-After on 429 and on 503", () => {
    expect(
      apiErrorFromWire(429, body("resource_exhausted"), headers({ "Retry-After": "30" }))
        .retryAfterSeconds,
    ).toBe(30);
    expect(
      apiErrorFromWire(503, body("unavailable"), headers({ "Retry-After": "5" })).retryAfterSeconds,
    ).toBe(5);
  });

  it("reads an HTTP date, never below zero", () => {
    const now = Date.parse("2026-11-16T10:00:00Z");
    const later = new Date(now + 12_000).toUTCString();
    const past = new Date(now - 60_000).toUTCString();
    expect(
      apiErrorFromWire(429, body("resource_exhausted"), headers({ "Retry-After": later }), now)
        .retryAfterSeconds,
    ).toBe(12);
    expect(
      apiErrorFromWire(429, body("resource_exhausted"), headers({ "Retry-After": past }), now)
        .retryAfterSeconds,
    ).toBe(0);
  });

  it("ignores a header that is neither, and is not set on other families", () => {
    expect(
      apiErrorFromWire(429, body("resource_exhausted"), headers({ "Retry-After": "soon" }))
        .retryAfterSeconds,
    ).toBe(undefined);
    expect(
      apiErrorFromWire(404, body("not_found"), headers({ "Retry-After": "30" })).retryAfterSeconds,
    ).toBe(undefined);
    expect(
      apiErrorFromWire(429, body("resource_exhausted"), headers()).retryAfterSeconds,
    ).toBeUndefined();
  });
});

describe("the network error and the cancellation", () => {
  it("networkError is a typed unavailable error of kind network, keeping its cause", () => {
    const cause = new TypeError("Failed to fetch");
    const e = networkError(cause);
    expect(e).toBeInstanceOf(NetworkError);
    expect(isApiError(e, "unavailable")).toBe(true);
    expect(e.kind).toBe("network");
    expect(e.cause).toBe(cause);
    expect(isNotAvailable(e)).toBe(false);
  });

  it("a thrown TypeError and the typed network error are the same thing to every check", () => {
    const typed = networkError(new TypeError("Failed to fetch"));
    const bare = new TypeError("Failed to fetch");
    for (const e of [typed, bare]) {
      expect(isNetworkError(e)).toBe(true);
      expect(isRetryableError(e)).toBe(true);
      expect(isCancelled(e)).toBe(false);
    }
  });

  it("answers from the server are not network errors", () => {
    for (const e of [
      new ApiError("unavailable", "x"),
      new NotAvailableError("oversight.getWall"),
      new ApiError("not_found", "x"),
    ])
      expect(isNetworkError(e)).toBe(false);
  });

  it("CancelledError is not an ApiError, not the conflict kind, and is never retried", () => {
    const e = new CancelledError();
    expect(isCancelled(e)).toBe(true);
    expect(isApiError(e)).toBe(false);
    expect(isApiError(e, "aborted")).toBe(false);
    expect(isNetworkError(e)).toBe(false);
    expect(isRetryableError(e)).toBe(false);
    expect(e.kind).toBe("cancelled");
  });

  it("retries unavailable and aborted, nothing else", () => {
    expect(isRetryableError(new ApiError("unavailable", "x"))).toBe(true);
    expect(isRetryableError(new ApiError("aborted", "x"))).toBe(true);
    expect(isRetryableError(new NotAvailableError("x"))).toBe(false);
    for (const code of [
      "unauthenticated",
      "permission_denied",
      "not_found",
      "invalid_argument",
      "failed_precondition",
      "resource_exhausted",
    ] as const)
      expect(isRetryableError(new ApiError(code, "x"))).toBe(false);
  });
});

describe("errorToWire: the inverse of apiErrorFromWire", () => {
  const errors: ApiError[] = [
    new ApiError("unauthenticated", "Sign in.", [], "session_idle"),
    new ApiError("permission_denied", "Not for your role."),
    new ApiError("not_found", "Not found."),
    new ApiError(
      "invalid_argument",
      "Fix it.",
      [
        { field: "grounds", message: "Remove the name.", reason: "names_not_accepted" },
        { field: "owner", message: "Choose an owner." },
      ],
      "person_in_text",
    ),
    new ApiError("failed_precondition", "Wrong state.", [], "wrong_status"),
    new ApiError("aborted", "Stale.", [], "stale_revision"),
    new ApiError("resource_exhausted", "Slow down.", [], "assistant_rate_limit", undefined, 12),
    new ApiError("unavailable", "Try later.", [], undefined, undefined, 3),
    new ApiError(
      "permission_denied",
      "Sign in again.",
      [{ field: "purpose", message: "approval" }],
      "reauth_required",
    ),
  ];

  it.each(errors.map((e) => [`${e.code} ${e.reason ?? ""}`.trim(), e] as const))(
    "round-trips %s",
    (_name, error) => {
      const wire = errorToWire(error, { requestId: "req_1" });
      const back = apiErrorFromWire(wire.status, wire.body, headers(wire.headers));
      expect(back.code).toBe(error.code);
      expect(back.message).toBe(error.message);
      expect(back.reason).toBe(error.reason);
      expect(back.details).toEqual(error.details);
      expect(back.retryAfterSeconds).toBe(error.retryAfterSeconds);
      expect(back.requestId).toBe("req_1");
    },
  );

  it("is the platform's body: Encore's code and message, details with the stable code", () => {
    const wire = errorToWire(
      new ApiError(
        "invalid_argument",
        "Fix it.",
        [{ field: "grounds", message: "No names." }],
        "person_in_text",
      ),
      { requestId: "req_9" },
    );
    expect(wire.body).toEqual({
      code: "invalid_argument",
      message: "Fix it.",
      details: {
        fields: [
          { field: "grounds", message: "No names." },
          { field: "code", message: "oversight_person_in_text" },
        ],
        requestId: "req_9",
      },
    });
    expect(wire.headers["X-Request-Id"]).toBe("req_9");
    // Encore's own detail: `details` is null when there is nothing in it.
    expect(errorToWire(new ApiError("unavailable", "x")).body.details).toBeNull();
  });

  it("sends the platform's own code where one exists, and a proposal otherwise", () => {
    const code = (e: ApiError) =>
      (errorToWire(e).body.details?.fields ?? []).find((f) => f.field === "code")?.message;
    expect(code(errors[8]!)).toBe("step_up_required");
    expect(code(errors[4]!)).toBe("oversight_wrong_status");
  });

  it("names a catalogue code for a refusal with no reason: one per family", () => {
    const code = (family: ApiError["code"]) =>
      (errorToWire(new ApiError(family, "x")).body.details?.fields ?? []).find(
        (f) => f.field === "code",
      )?.message;
    expect(code("unauthenticated")).toBe("sign_in_required");
    expect(code("permission_denied")).toBe("missing_permission");
    expect(code("invalid_argument")).toBe("invalid_input");
    expect(code("resource_exhausted")).toBe("rate_limited");
    expect(code("not_found")).toBe("oversight_not_found");
    expect(code("failed_precondition")).toBe("oversight_precondition_failed");
    expect(code("aborted")).toBe("oversight_conflict");
    expect(code("unavailable")).toBeUndefined();
  });

  it("uses Encore's status for every family: failed_precondition is 400, a stale revision 409, never 412", () => {
    const status = (e: ApiError, ifMatch?: boolean) =>
      errorToWire(e, { requestId: ifMatch ? "x" : "y" }).status;
    expect(status(new ApiError("unauthenticated", "x"))).toBe(401);
    expect(status(new ApiError("permission_denied", "x"))).toBe(403);
    expect(status(new ApiError("not_found", "x"))).toBe(404);
    expect(status(new ApiError("invalid_argument", "x"))).toBe(400);
    expect(status(new ApiError("failed_precondition", "x"))).toBe(400);
    expect(status(new ApiError("aborted", "Stale.", [], "stale_revision"))).toBe(409);
    expect(status(new ApiError("resource_exhausted", "x"))).toBe(429);
    expect(status(new ApiError("unavailable", "x"))).toBe(503);
  });

  it("repeats a stable code it was given and could not map", () => {
    const back = apiErrorFromWire(
      400,
      body("failed_precondition", "x", coded("something_new_here")),
      headers(),
    );
    const again = errorToWire(back);
    expect(again.body.details?.fields).toContainEqual({
      field: "code",
      message: "something_new_here",
    });
  });

  it("sends Retry-After and details.retryAfter on 429 and 503 only", () => {
    expect(errorToWire(errors[6]!).headers["Retry-After"]).toBe("12");
    expect(errorToWire(errors[6]!).body.details?.retryAfter).toBe(12);
    expect(errorToWire(errors[7]!).headers["Retry-After"]).toBe("3");
    expect(
      errorToWire(new ApiError("not_found", "x", [], undefined, undefined, 5)).headers,
    ).toEqual({});
  });
});
