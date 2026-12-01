import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { sessionUnreachable } from "../session-status.function";

/*
 * ACA-2928 (owner screenshot, staging, API down): the console showed "Can't reach Academorix" AND
 * "Your role can't see overview". The route gate read a session that never answered as "no role".
 * Only a real answer about the person (a 4xx) is a role statement; a read that got no answer
 * (no connection, a timeout, a 5xx, the API in maintenance) shows the can't-reach state. Either way
 * the page itself stays closed (the gate renders no children).
 */

describe("sessionUnreachable", () => {
  it("is false while `me` is known, or when nothing failed", () => {
    assert.equal(
      sessionUnreachable({ hasMe: true, meError: new TypeError("Failed to fetch") }),
      false,
    );
    assert.equal(sessionUnreachable({ hasMe: false, meError: null }), false);
    assert.equal(sessionUnreachable({ hasMe: false, meError: undefined }), false);
  });

  it("is true for a read that got no answer: network, timeout, 5xx, maintenance 503", () => {
    const lost = [
      new TypeError("Failed to fetch"),
      { code: "unavailable", status: 0 },
      { code: "unavailable", status: 503 },
      { code: "internal", status: 500 },
      { code: "deadline_exceeded" },
      { statusCode: 502 },
      { name: "NetworkError" },
      "boom",
    ];
    for (const meError of lost)
      assert.equal(sessionUnreachable({ hasMe: false, meError }), true, JSON.stringify(meError));
  });

  it("is false for a real answer: the role message (or sign-in) stays theirs", () => {
    const answered = [
      { code: "permission_denied", status: 403 },
      { code: "unauthenticated", status: 401 },
      { code: "not_found" },
      { code: "failed_precondition" },
      { statusCode: 403 },
      { status: 429, code: "resource_exhausted" },
    ];
    for (const meError of answered)
      assert.equal(sessionUnreachable({ hasMe: false, meError }), false, JSON.stringify(meError));
  });
});
