// Unit tests for the sweep's stable-code parsing and baseline (K1). No backend needed:
// `pnpm --filter @academorix/journeys test:unit` (node --test; Node strips the .ts types).
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  gapKey,
  inScope,
  isDecodeRejection,
  isRuntimeRejection,
  mergeBaseline,
  parseBaseline,
  stableErrorCode,
} from "./error-code.ts";

describe("stableErrorCode", () => {
  it("reads the code from details.fields, as the console does", () => {
    const body = {
      code: "not_found",
      message: "audit event not found",
      details: { fields: [{ field: "code", message: "audit_event_not_found" }] },
    };
    assert.equal(stableErrorCode(body), "audit_event_not_found");
  });

  it("finds the code after real field errors and other details", () => {
    const body = {
      code: "invalid_argument",
      message: "enter a valid email address",
      details: {
        retryAfter: 3,
        fields: [
          { field: "email", message: "Enter a valid email address" },
          { field: "code", message: "identity_enter_valid_email_address" },
        ],
      },
    };
    assert.equal(stableErrorCode(body), "identity_enter_valid_email_address");
  });

  it("accepts details given as a bare list", () => {
    assert.equal(
      stableErrorCode({ details: [{ field: "code", message: "invalid_cursor" }] }),
      "invalid_cursor",
    );
  });

  it("ignores Encore's coarse top-level code", () => {
    assert.equal(stableErrorCode({ code: "not_found", message: "x", details: null }), undefined);
    assert.equal(stableErrorCode({ code: "invalid_argument", message: "x" }), undefined);
  });

  it("ignores a field named code that is not a snake_case code", () => {
    const fields = (message) => ({ details: { fields: [{ field: "code", message }] } });
    assert.equal(stableErrorCode(fields("Enter the 6-digit code")), undefined);
    assert.equal(stableErrorCode(fields("NotSnake")), undefined);
    assert.equal(stableErrorCode(fields(42)), undefined);
    assert.equal(
      stableErrorCode({ details: { fields: [{ field: "plan_limit", message: "athletes" }] } }),
      undefined,
    );
  });

  it("is undefined for bodies that are not error objects", () => {
    for (const b of [
      undefined,
      null,
      "oops",
      3,
      [],
      { details: "x" },
      { details: { fields: "x" } },
    ])
      assert.equal(stableErrorCode(b), undefined);
  });
});

describe("isDecodeRejection", () => {
  it("matches the runtime's own decoding refusals", () => {
    assert.equal(isDecodeRejection({ message: "unable to decode request body" }), true);
    assert.equal(isDecodeRejection({ message: "unable to decode query string" }), true);
    assert.equal(isDecodeRejection({ message: "invalid path parameter" }), true);
  });

  it("does not match a service's refusal", () => {
    assert.equal(isDecodeRejection({ message: "a team needs a name" }), false);
    assert.equal(isDecodeRejection({ message: "invalid cursor" }), false);
    assert.equal(isDecodeRejection(undefined), false);
  });
});

describe("isRuntimeRejection", () => {
  it("matches refusals no handler wrote", () => {
    // The HTTP layer's refusal of a 200,000-character path: a 400 with an empty body.
    assert.equal(isRuntimeRejection(undefined), true);
    assert.equal(isRuntimeRejection("Bad Request"), true);
    assert.equal(isRuntimeRejection({ message: "no code" }), true);
    assert.equal(
      isRuntimeRejection({ code: "invalid_argument", message: "unable to decode request body" }),
      true,
    );
    assert.equal(
      isRuntimeRejection({
        code: "invalid_argument",
        message: "Connection header did not include 'upgrade'",
        details: null,
      }),
      true,
    );
  });

  it("does not match an error object a service threw", () => {
    assert.equal(
      isRuntimeRejection({ code: "invalid_argument", message: "a team needs a name" }),
      false,
    );
    assert.equal(isRuntimeRejection({ code: "not_found", message: "x", details: null }), false);
  });
});

describe("baseline", () => {
  const key = gapKey({
    service: "tenancy",
    method: "POST",
    path: "/tenancy/teams",
    check: "malformed",
    variant: "name: wrong type",
  });

  it("keys a gap by service, method, path, check and variant", () => {
    assert.equal(key, "tenancy POST /tenancy/teams [malformed] name: wrong type");
  });

  it("parses the committed file, and treats a missing or broken one as empty", () => {
    assert.deepEqual([...parseBaseline(JSON.stringify({ about: "x", gaps: [key, 3] }))], [key]);
    assert.equal(parseBaseline(null).size, 0);
    assert.equal(parseBaseline("{not json").size, 0);
    assert.equal(parseBaseline(JSON.stringify({ gaps: "x" })).size, 0);
  });

  it("scopes a key to the services and writes a run covered", () => {
    assert.equal(inScope(key, { services: null, writes: true }), true);
    assert.equal(inScope(key, { services: ["people"], writes: true }), false);
    assert.equal(inScope(key, { services: ["tenancy"], writes: false }), false);
    assert.equal(
      inScope("tenancy GET /tenancy/teams [valid] valid", { services: null, writes: false }),
      true,
    );
  });

  it("rewrites from what was seen and keeps what the run did not cover", () => {
    const other = "people GET /people/athletes [valid] valid";
    const fixed = "tenancy GET /tenancy/seasons [valid] valid";
    const next = mergeBaseline([other, fixed], [key], (k) =>
      inScope(k, { services: ["tenancy"], writes: true }),
    );
    assert.deepEqual(next, [other, key].sort());
  });
});
