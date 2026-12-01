// Unit tests for the password-less e2e sign-in guard. No backend needed:
// `pnpm --filter @academorix/journeys test:unit` (node --test; Node strips the .ts types).
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { devSessionAllowed, isLocalApiUrl } from "./dev-session-guard.ts";

describe("isLocalApiUrl", () => {
  it("accepts an API origin on this machine", () => {
    for (const url of [
      "http://localhost:4000",
      "http://localhost:4000/",
      "http://127.0.0.1:4000",
      "http://[::1]:4000",
      "http://localhost",
      "https://localhost:4443",
    ])
      assert.equal(isLocalApiUrl(url), true, url);
  });

  it("refuses staging, production and look-alikes", () => {
    for (const url of [
      "https://api.staging.academorix.com",
      "https://api.academorix.com",
      "https://staging-api.encr.app",
      "http://localhost.evil.example:4000",
      "http://localhost:4000.evil.example",
      "http://localhost@api.academorix.com",
      "http://user:pw@localhost:4000",
      "http://10.0.0.5:4000",
      "http://0.0.0.0:4000",
      "http://127.0.0.2:4000",
      "http://localhost:4000/api",
      "ftp://localhost:4000",
      "localhost:4000",
      "",
      undefined,
      null,
    ])
      assert.equal(isLocalApiUrl(url), false, String(url));
  });
});

describe("devSessionAllowed", () => {
  it("allows the fallback only against a local API with no password", () => {
    assert.equal(devSessionAllowed("http://localhost:4000", undefined), true);
    assert.equal(devSessionAllowed("http://127.0.0.1:4000", ""), true);
  });

  it("never runs when a password is set, even locally", () => {
    assert.equal(devSessionAllowed("http://localhost:4000", "a-set-password"), false);
  });

  it("never runs against a deployed API, with or without a password", () => {
    assert.equal(devSessionAllowed("https://api.staging.academorix.com", undefined), false);
    assert.equal(devSessionAllowed("https://api.academorix.com", undefined), false);
    assert.equal(devSessionAllowed("https://api.academorix.com", "pw"), false);
    assert.equal(devSessionAllowed(undefined, undefined), false);
  });
});
