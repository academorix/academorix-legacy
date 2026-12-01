import assert from "node:assert/strict";
import { describe, it } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const { scrubEvent, NO_DATA_COLLECTION } =
  await import("../../src/functions/error-reporting.function.ts");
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
    // `/join/<token>` is a credential in the path: the route is kept, the token and query go.
    assert.deepEqual(e.request, { url: "https://academorix.com/join/:token" });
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

  it("masks a pay token, a join token, a share token and a signing id in the address and the transaction", () => {
    const pay = scrubEvent({
      type: undefined,
      transaction: "/pay/Xk3_aB9-LmN0pQrStUvWxYz1234567890abcdefghi",
      request: { url: "https://academorix.com/ar/pay/Xk3_aB9?redirect_status=succeeded#x" },
    });
    assert.equal(pay.request.url, "https://academorix.com/ar/pay/:token");
    assert.equal(pay.transaction, "/pay/:token");
    const sign = scrubEvent({
      type: undefined,
      transaction: "/zh-hans/documents/sign/doc_123/",
      request: { url: "https://academorix.com/documents/sign/doc_123?x=1" },
    });
    assert.equal(sign.request.url, "https://academorix.com/documents/sign/:id");
    assert.equal(sign.transaction, "/zh-hans/documents/sign/:id/");
    const share = scrubEvent({
      type: undefined,
      transaction: "/s/abc123",
      request: { url: "https://academorix.com/s/abc123" },
    });
    assert.equal(share.request.url, "https://academorix.com/s/:token");
    assert.equal(share.transaction, "/s/:token");
  });

  it("masks an account deletion token in the address and the transaction", () => {
    const del = scrubEvent({
      type: undefined,
      transaction: "/ar/delete-account/Xk3_aB9-LmN0pQrStUvWxYz",
      request: { url: "https://academorix.com/delete-account/Xk3_aB9-LmN0pQrStUvWxYz?x=1#y" },
    });
    assert.equal(del.request.url, "https://academorix.com/delete-account/:token");
    assert.equal(del.transaction, "/ar/delete-account/:token");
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
    const src = readFileSync(
      new URL("../../src/functions/error-reporting.function.ts", import.meta.url),
      "utf8",
    );
    const init = src.slice(src.indexOf("Sentry.init({"));
    assert.match(init, /dataCollection:\s*NO_DATA_COLLECTION/);
    assert.match(init, /tracesSampleRate:\s*0/);
    assert.doesNotMatch(init, /replay/i);
  });
});
