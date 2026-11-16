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
  isRetryableError,
  NetworkError,
  networkError,
  NotAvailableError,
} from "./index";

/*
 * The error wire format (docs/specs/oversight-api.md, "Wire protocol"): the status decides the
 * code, the envelope carries message, reason, details and the request id, and the network
 * failure and the cancellation each have one typed shape every screen and the retry policy agree on.
 */

const headers = (h: Record<string, string> = {}) => ({
  get: (name: string) =>
    Object.entries(h).find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1] ?? null,
});

const envelope = (error: Record<string, unknown>) => ({ error });

describe("apiErrorFromWire: the status map", () => {
  const cases: [number, string][] = [
    [401, "unauthenticated"],
    [403, "permission_denied"],
    [404, "not_found"],
    [400, "invalid_argument"],
    [422, "invalid_argument"],
    [409, "failed_precondition"],
    [412, "failed_precondition"],
    [429, "resource_exhausted"],
    [502, "unavailable"],
    [503, "unavailable"],
    [504, "unavailable"],
    [500, "unavailable"],
  ];
  it.each(cases)("%i is %s", (status, code) => {
    const e = apiErrorFromWire(status, envelope({ message: "Words." }), headers());
    expect(e).toBeInstanceOf(ApiError);
    expect(e.code).toBe(code);
    expect(e.message).toBe("Words.");
  });

  it("is decided by the status, not by a code in the body", () => {
    // A proxy or a bug cannot turn a 403 into success-shaped words, or a 503 into a user error.
    expect(apiErrorFromWire(403, envelope({ code: "not_found" }), headers()).code).toBe(
      "permission_denied",
    );
    expect(apiErrorFromWire(503, envelope({ code: "invalid_argument" }), headers()).code).toBe(
      "unavailable",
    );
  });

  it("tells a stale revision (aborted) from a failed precondition on 409 and 412", () => {
    for (const status of [409, 412]) {
      const stale = apiErrorFromWire(
        status,
        envelope({ code: "aborted", reason: "stale_revision" }),
        headers(),
      );
      expect(stale.code).toBe("aborted");
      expect(stale.reason).toBe("stale_revision");
      const pre = apiErrorFromWire(
        status,
        envelope({ code: "failed_precondition", reason: "same_approver" }),
        headers(),
      );
      expect(pre.code).toBe("failed_precondition");
      expect(pre.reason).toBe("same_approver");
      expect(apiErrorFromWire(status, envelope({}), headers()).code).toBe("failed_precondition");
    }
  });
});

describe("apiErrorFromWire: the envelope", () => {
  it("keeps reason, details and the request id", () => {
    const e = apiErrorFromWire(
      400,
      envelope({
        code: "invalid_argument",
        message: "Check the form.",
        reason: "person_in_text",
        details: [
          { field: "grounds", message: "Remove the name." },
          { field: "owner", message: "Choose an owner." },
        ],
        requestId: "req_1",
      }),
      headers(),
    );
    expect(e.reason).toBe("person_in_text");
    expect(e.requestId).toBe("req_1");
    expect(e.details).toEqual([
      { field: "grounds", message: "Remove the name." },
      { field: "owner", message: "Choose an owner." },
    ]);
  });

  it("drops details that are not a field and a message", () => {
    const e = apiErrorFromWire(
      400,
      envelope({ details: [{ field: 1, message: "x" }, null, { field: "a", message: "b" }, "c"] }),
      headers(),
    );
    expect(e.details).toEqual([{ field: "a", message: "b" }]);
  });

  it("falls back to the X-Request-Id header, and the envelope's id wins when both are sent", () => {
    expect(
      apiErrorFromWire(500, envelope({}), headers({ "X-Request-Id": "req_h" })).requestId,
    ).toBe("req_h");
    expect(
      apiErrorFromWire(500, envelope({ requestId: "req_b" }), headers({ "x-request-id": "req_h" }))
        .requestId,
    ).toBe("req_b");
    expect(apiErrorFromWire(500, envelope({}), headers()).requestId).toBeUndefined();
  });

  it("gives a typed error from the status when the body is not the envelope", () => {
    for (const body of [
      undefined,
      null,
      "<html>Bad gateway</html>",
      7,
      [],
      { message: "x" },
      { error: "x" },
    ]) {
      const e = apiErrorFromWire(502, body, headers());
      expect(e).toBeInstanceOf(ApiError);
      expect(e.code).toBe("unavailable");
      expect(e.message.length).toBeGreaterThan(0);
      expect(e.details).toEqual([]);
      expect(e.reason).toBeUndefined();
    }
    const four = apiErrorFromWire(403, "Forbidden", headers());
    expect(four.code).toBe("permission_denied");
  });
});

describe("apiErrorFromWire: Retry-After", () => {
  it("reads delta-seconds on 429 and on 503", () => {
    expect(
      apiErrorFromWire(429, envelope({}), headers({ "Retry-After": "30" })).retryAfterSeconds,
    ).toBe(30);
    expect(
      apiErrorFromWire(503, envelope({}), headers({ "Retry-After": "5" })).retryAfterSeconds,
    ).toBe(5);
  });

  it("reads an HTTP date, never below zero", () => {
    const now = Date.parse("2026-11-16T10:00:00Z");
    const later = new Date(now + 12_000).toUTCString();
    const past = new Date(now - 60_000).toUTCString();
    expect(
      apiErrorFromWire(429, envelope({}), headers({ "Retry-After": later }), now).retryAfterSeconds,
    ).toBe(12);
    expect(
      apiErrorFromWire(429, envelope({}), headers({ "Retry-After": past }), now).retryAfterSeconds,
    ).toBe(0);
  });

  it("ignores a header that is neither, and is not set on other codes", () => {
    expect(
      apiErrorFromWire(429, envelope({}), headers({ "Retry-After": "soon" })).retryAfterSeconds,
    ).toBe(undefined);
    expect(
      apiErrorFromWire(404, envelope({}), headers({ "Retry-After": "30" })).retryAfterSeconds,
    ).toBe(undefined);
    expect(apiErrorFromWire(429, envelope({}), headers()).retryAfterSeconds).toBeUndefined();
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
      [{ field: "grounds", message: "Remove the name." }],
      "person_in_text",
    ),
    new ApiError("failed_precondition", "Wrong state.", [], "wrong_status"),
    new ApiError("aborted", "Stale.", [], "stale_revision"),
    new ApiError("resource_exhausted", "Slow down.", [], "assistant_rate_limit", undefined, 12),
    new ApiError("unavailable", "Try later.", [], undefined, undefined, 3),
  ];

  it.each(errors.map((e) => [e.code, e] as const))("round-trips %s", (_code, error) => {
    const wire = errorToWire(error, { requestId: "req_1" });
    const back = apiErrorFromWire(wire.status, wire.body, headers(wire.headers));
    expect(back.code).toBe(error.code);
    expect(back.message).toBe(error.message);
    expect(back.reason).toBe(error.reason);
    expect(back.details).toEqual(error.details);
    expect(back.retryAfterSeconds).toBe(error.retryAfterSeconds);
    expect(back.requestId).toBe("req_1");
  });

  it("answers 409 for a stale revision in the body and 412 when If-Match failed", () => {
    const stale = new ApiError("aborted", "Stale.", [], "stale_revision");
    expect(errorToWire(stale).status).toBe(409);
    expect(errorToWire(stale, { ifMatch: true }).status).toBe(412);
    expect(errorToWire(new ApiError("failed_precondition", "x")).status).toBe(409);
  });

  it("sends Retry-After on 429 and 503 only", () => {
    expect(errorToWire(errors[6]!).headers["Retry-After"]).toBe("12");
    expect(errorToWire(errors[7]!).headers["Retry-After"]).toBe("3");
    expect(
      errorToWire(new ApiError("not_found", "x", [], undefined, undefined, 5)).headers,
    ).toEqual({});
  });
});
