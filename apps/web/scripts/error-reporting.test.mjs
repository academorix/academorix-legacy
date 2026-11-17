import assert from "node:assert/strict";
import { describe, it } from "node:test";

import "../../../tools/scripts/ts-resolve.mjs";

const { scrubEvent, NO_DATA_COLLECTION } = await import("../lib/error-reporting.ts");
const { readFileSync } = await import("node:fs");

describe("scrubEvent", () => {
  it("removes user, cookies, headers, body and the query string", () => {
    const e = scrubEvent({
      type: undefined,
      user: { email: "a@b.c", ip_address: "1.2.3.4" },
      request: {
        url: "https://academorix.com/join/abc?email=a%40b.c#x",
        cookies: { s: "1" },
        headers: { cookie: "s=1" },
        data: "{}",
        query_string: "email=a%40b.c",
      },
    });
    assert.equal(e.user, undefined);
    assert.deepEqual(e.request, { url: "https://academorix.com/join/abc" });
  });

  it("masks a certificate number and a QR token in the address and the transaction", () => {
    const e = scrubEvent({
      type: undefined,
      transaction: "/ar/c/7Gk2Qx9fT4mWz8LbQ1",
      request: { url: "https://academorix.com/check/ELT-2026-0481?x=1#y" },
    });
    assert.equal(e.request.url, "https://academorix.com/check/:number");
    assert.equal(e.transaction, "/ar/c/:token");
  });
});

describe("what crash reports collect (ADR 0008)", () => {
  it("collects nothing: every Sentry 11 data option is off", () => {
    assert.deepEqual(NO_DATA_COLLECTION, {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    });
  });

  it("hands exactly that to Sentry.init, with no tracing and no replay", () => {
    const src = readFileSync(new URL("../lib/error-reporting.ts", import.meta.url), "utf8");
    const init = src.slice(src.indexOf("Sentry.init({"));
    assert.match(init, /dataCollection:\s*NO_DATA_COLLECTION/);
    assert.match(init, /tracesSampleRate:\s*0/);
    assert.doesNotMatch(init, /replay/i);
  });
});
