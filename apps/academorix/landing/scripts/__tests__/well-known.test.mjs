import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { humansTxt, securityTxt } from "../../src/functions/marketing/well-known.function.ts";

const SITE = "https://academorix.com";

describe("securityTxt", () => {
  const now = new Date("2026-10-17T12:00:00Z");
  const body = securityTxt(SITE, now);

  it("carries the RFC 9116 required fields", () => {
    assert.match(body, /^Contact: https:\/\/academorix\.com\/trust#disclosure$/m);
    assert.match(body, /^Expires: \d{4}-\d{2}-\d{2}T00:00:00\.000Z$/m);
    assert.match(body, /^Canonical: https:\/\/academorix\.com\/\.well-known\/security\.txt$/m);
  });

  it("expires in the future and within a year", () => {
    const expires = new Date(/^Expires: (.+)$/m.exec(body)[1]);
    assert.ok(expires > now);
    assert.ok(expires.getTime() - now.getTime() < 365 * 86_400_000);
  });
});

describe("humansTxt", () => {
  it("links security.txt and the status page", () => {
    const body = humansTxt(SITE, "https://status.academorix.com");
    assert.match(body, /^Security: https:\/\/academorix\.com\/\.well-known\/security\.txt$/m);
    assert.match(body, /^Status: https:\/\/status\.academorix\.com$/m);
  });
});
