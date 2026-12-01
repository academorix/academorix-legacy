/**
 * @file realm-sign-in-url.test.ts
 * @description Where the console sends a session the realm in use refuses (ACA-2778): the
 * academy's existing realm sign-in, else the platform's sign-in; never anywhere else.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { realmSignInUrl } from "../workspace-host.function";

describe("realmSignInUrl", () => {
  it("sends an academy's session to its realm sign-in on the sign-in host", () => {
    const url = realmSignInUrl({ kind: "academy", slug: "elite" }, "academorix.com");
    assert.match(url, /^https:\/\/[a-z0-9.-]+\.academorix\.com\/sign-in\?workspace=elite$/);
  });

  it("uses this console's own sign-in where the environment has no workspace hosts", () => {
    assert.equal(
      realmSignInUrl({ kind: "academy", slug: "elite" }, ""),
      "/sign-in?workspace=elite",
    );
  });

  it("sends an organization's session to the platform sign-in (its email finds the organization)", () => {
    assert.equal(realmSignInUrl({ kind: "organization", slug: null }, ""), "/sign-in");
  });

  it("never carries a slug that isn't one", () => {
    assert.equal(realmSignInUrl({ kind: "academy", slug: "evil.example.com/x" }, ""), "/sign-in");
    assert.equal(realmSignInUrl({ kind: "academy", slug: null }, ""), "/sign-in");
  });
});
