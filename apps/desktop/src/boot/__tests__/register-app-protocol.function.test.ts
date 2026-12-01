// Academorix file contract:
// Purpose: app://console answers the bundled file with its type and our CSP; everything refused or missing is a 404.
// Boundary: tests over a fake file reader.
// Runtime: node --test.
// Governing contract: boot/register-app-protocol.function.ts; ADR 0251.

import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";

import { answerAppRequest, type FileReader } from "../register-app-protocol.function.ts";

const ROOT = join("/app", "renderer");
const files: FileReader = {
  read: async (absolute) =>
    absolute === join(ROOT, "index.html") || absolute === join(ROOT, "assets", "a.js")
      ? new TextEncoder().encode("x")
      : null,
};

test("a file and a route answer 200 with their type and the CSP", async () => {
  const js = await answerAppRequest("app://console/assets/a.js", ROOT, "csp-x", files);
  assert.equal(js.status, 200);
  assert.equal(js.headers["Content-Type"], "text/javascript; charset=utf-8");
  assert.equal(js.headers["Content-Security-Policy"], "csp-x");
  assert.equal(js.headers["X-Content-Type-Options"], "nosniff");
  const route = await answerAppRequest("app://console/people/athletes", ROOT, "csp-x", files);
  assert.equal(route.status, 200);
  assert.equal(route.headers["Content-Type"], "text/html; charset=utf-8");
});

test("refused, foreign and missing paths answer 404 with no body", async () => {
  for (const url of [
    "app://console/%2E%2E%2Fmain.js",
    "app://other/index.html",
    "app://console/assets/missing.js",
  ]) {
    const r = await answerAppRequest(url, ROOT, "csp-x", files);
    assert.equal(r.status, 404, url);
    assert.equal(r.body, null, url);
  }
});
