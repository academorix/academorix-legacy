// Academorix file contract:
// Purpose: every CSP directive for the production, staging and local builds.
// Boundary: pure function tests.
// Runtime: node --test.
// Governing contract: functions/build-csp.function.ts; ADR 0251.

import assert from "node:assert/strict";
import { test } from "node:test";

import { buildCsp } from "../build-csp.function.ts";

const directives = (csp: string) =>
  new Map(csp.split("; ").map((d) => [d.split(" ")[0], d.split(" ").slice(1).join(" ")]));

test("production: the API only, pictures from the listed hosts, no eval", () => {
  const d = directives(
    buildCsp({
      apiUrl: "https://api.academorix.com/x",
      imgHosts: ["https://media.academorix.com"],
    }),
  );
  assert.equal(d.get("default-src"), "'self'");
  assert.equal(d.get("script-src"), "'self'");
  assert.equal(d.get("connect-src"), "'self' https://api.academorix.com wss://api.academorix.com");
  assert.equal(
    d.get("img-src"),
    "'self' data: blob: https://api.academorix.com https://media.academorix.com",
  );
  assert.equal(d.get("font-src"), "'self' data:");
  assert.equal(d.get("style-src"), "'self' 'unsafe-inline'");
  assert.equal(d.get("object-src"), "'none'");
  assert.equal(d.get("base-uri"), "'self'");
  assert.equal(d.get("form-action"), "'self'");
  assert.equal(d.get("frame-ancestors"), "'none'");
});

test("staging: its own API; no host list means any https picture, as the Tauri build", () => {
  const d = directives(buildCsp({ apiUrl: "https://api.staging.academorix.com", imgHosts: [] }));
  assert.equal(
    d.get("connect-src"),
    "'self' https://api.staging.academorix.com wss://api.staging.academorix.com",
  );
  assert.equal(d.get("img-src"), "'self' data: blob: https:");
});

test("a local build talks to its local API over ws", () => {
  const d = directives(buildCsp({ apiUrl: "http://localhost:4000", imgHosts: [] }));
  assert.equal(d.get("connect-src"), "'self' http://localhost:4000 ws://localhost:4000");
});

test("nothing ever allows eval or inline scripts", () => {
  for (const apiUrl of ["https://api.academorix.com", "http://localhost:4000"]) {
    const csp = buildCsp({ apiUrl, imgHosts: [] });
    assert.doesNotMatch(csp, /unsafe-eval/);
    assert.doesNotMatch(directives(csp).get("script-src") ?? "", /unsafe-inline/);
  }
});
