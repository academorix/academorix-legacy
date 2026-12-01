// Academorix file contract:
// Purpose: what each server answer to the desktop sign-out means, and that the call carries the token only as the bearer.
// Boundary: tests over a fake fetch.
// Runtime: node --test.
// Governing contract: functions/sign-out-call.function.ts; services/id/identity/src/modules/identity/actions/desktop-sign-in.action.ts.

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  callDesktopSignOut,
  classifyAnswer,
  errorCodeOf,
  type FetchLike,
} from "../sign-out-call.function.ts";

const coded = (code: string) => ({
  code: "x",
  message: "m",
  details: { fields: [{ field: "code", message: code }] },
});

test("2xx ends; unknown, expired and revoked answers say there is nothing to end", () => {
  assert.deepEqual(classifyAnswer(200, { ok: true }), { kind: "ended" });
  assert.deepEqual(classifyAnswer(204, null), { kind: "ended" });
  assert.deepEqual(classifyAnswer(400, coded("identity_only_desktop_app_signs_out_here")), {
    kind: "gone",
    why: "unknown",
  });
  assert.deepEqual(classifyAnswer(404, null), { kind: "gone", why: "unknown" });
  assert.deepEqual(classifyAnswer(401, { code: "unauthenticated" }), {
    kind: "gone",
    why: "expired",
  });
  assert.deepEqual(classifyAnswer(400, coded("identity_session_expired")), {
    kind: "gone",
    why: "expired",
  });
  assert.deepEqual(classifyAnswer(401, coded("identity_session_revoked")), {
    kind: "gone",
    why: "revoked",
  });
  assert.deepEqual(classifyAnswer(410, null), { kind: "gone", why: "revoked" });
});

test("the server's own problems stay server problems", () => {
  assert.deepEqual(classifyAnswer(500, null), { kind: "server", status: 500 });
  assert.deepEqual(classifyAnswer(503, { code: "unavailable" }), { kind: "server", status: 503 });
  assert.deepEqual(classifyAnswer(429, coded("rate_limited")), { kind: "server", status: 429 });
  assert.deepEqual(classifyAnswer(403, coded("identity_not_available_in_support_session")), {
    kind: "server",
    status: 403,
  });
});

test("the code is read from the coded error's fields only", () => {
  assert.equal(errorCodeOf(coded("a_b")), "a_b");
  assert.equal(
    errorCodeOf({ details: { fields: [{ field: "other", message: "x" }, null, 3] } }),
    null,
  );
  assert.equal(errorCodeOf({ details: "x" }), null);
  assert.equal(errorCodeOf("x"), null);
});

test("one POST to the API's sign-out with the bearer; no answer is a network failure", async () => {
  const calls: { url: string; auth: string | undefined; method: string }[] = [];
  const ok: FetchLike = async (url, init) => {
    calls.push({ url, auth: init.headers.Authorization, method: init.method });
    return { status: 200, json: async () => ({ ok: true }) };
  };
  assert.deepEqual(
    await callDesktopSignOut(ok, "https://api.academorix.com/some/path", "fake-tok"),
    { kind: "ended" },
  );
  assert.deepEqual(calls, [
    {
      url: "https://api.academorix.com/identity/desktop/sign-out",
      auth: "Bearer fake-tok",
      method: "POST",
    },
  ]);
  const offline: FetchLike = async () => {
    throw new TypeError("fetch failed");
  };
  assert.deepEqual(await callDesktopSignOut(offline, "https://api.academorix.com", "fake-tok"), {
    kind: "network",
  });
  const notJson: FetchLike = async () => ({
    status: 502,
    json: async () => Promise.reject(new Error("html")),
  });
  assert.deepEqual(await callDesktopSignOut(notJson, "https://api.academorix.com", "fake-tok"), {
    kind: "server",
    status: 502,
  });
});
