/*
 * The demo staging check (scripts/demo-staging-check.mjs) sends nothing unless asked: read-only by
 * default, `--send` refused for production, without a test inbox, or with an address outside our
 * own domain. fetch is stubbed; no request leaves the machine.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  PAGE_MARKS,
  main,
  parseArgs,
  readAnswer,
  sendRefusal,
  testRequest,
} from "../demo-staging-check.mjs";

function stubFetch() {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method ?? "GET" });
    if (init.method === "POST")
      return new Response(JSON.stringify({ ok: true, ref: "3f9a2c71", delivered: true }), {
        status: 200,
      });
    if (String(url).endsWith("/api/forms/demo")) return new Response("", { status: 405 });
    return new Response(Object.values(PAGE_MARKS).flat().join(" "), { status: 200 });
  };
  return calls;
}

test("read-only by default: only GETs", async () => {
  const calls = stubFetch();
  const failed = await main(["--locales", "en"], () => {});
  assert.equal(failed, 0);
  assert.ok(calls.length > 0);
  assert.ok(calls.every((c) => c.method === "GET"));
});

test("--send is refused for production, without --to, or for an outside address", () => {
  const p = (argv) => sendRefusal(parseArgs(argv));
  assert.match(
    p(["--send", "--to", "t@academorix.com", "--base", "https://academorix.com"]),
    /production/,
  );
  assert.match(
    p(["--send", "--to", "t@academorix.com", "--base", "https://www.academorix.com"]),
    /production/,
  );
  assert.match(p(["--send"]), /--to/);
  assert.match(p(["--send", "--to", "someone@gmail.com"]), /test inbox/);
  assert.match(p(["--send", "--to", "t@academorix.com", "--locales", "en,ar,ru"]), /two languages/);
  assert.equal(p(["--send", "--to", "demo-check+aca2344@academorix.com"]), null);
  assert.equal(p([]), null);
});

test("a refused send makes no request at all", async () => {
  const calls = stubFetch();
  await assert.rejects(
    main(["--send", "--to", "x@gmail.com"], () => {}),
    /test inbox/,
  );
  assert.equal(calls.length, 0);
});

test("--send posts one marked request per language", async () => {
  const calls = stubFetch();
  const failed = await main(
    ["--send", "--to", "t@academorix.com", "--locales", "en,ar", "--gap", "0"],
    () => {},
  );
  assert.equal(failed, 0);
  assert.equal(calls.filter((c) => c.method === "POST").length, 2);
  const body = testRequest("t@academorix.com");
  assert.match(body.name, /^TEST ACA-2344/);
  assert.match(body.academy, /^TEST/);
  assert.equal(body.website, "");
});

test("an answer passes only with an 8-hex reference and delivery", () => {
  assert.deepEqual(readAnswer(200, { ok: true, ref: "3f9a2c71", delivered: true }), {
    pass: true,
    ref: "3f9a2c71",
  });
  assert.equal(readAnswer(200, { ok: true, delivered: true }).pass, false);
  assert.equal(readAnswer(200, { ok: true, ref: "3f9a2c71", delivered: false }).pass, false);
  assert.equal(readAnswer(503, { ok: false, error: "unavailable" }).pass, false);
});

test("unknown options and locales are refused", () => {
  assert.throws(() => parseArgs(["--sned"]), /Unknown option/);
  assert.throws(() => parseArgs(["--locales", "fr"]), /No page words/);
  assert.throws(() => parseArgs(["--to"]), /needs a value/);
});
