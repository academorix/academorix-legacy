/**
 * ACA-2344: every `200` of the forms handler (src/functions/forms/handler.function.ts) carries the request's short
 * reference, `ref` (8 hex), so the demo page's done state shows the same reference the emails
 * quote (src/components/land/sections/demo/submit.ts reads it). A honeypot hit gets one of the same
 * shape, never anything that tells a bot it was dropped. A refused payload is a `400` with no ref.
 * Runs with no ResendApiKey and a stubbed `fetch`, so nothing is sent anywhere.
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { afterEach, beforeEach, test } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

// The handler imports Next's `after` as the bundler spells it (`next/server`); Node's own ESM
// resolver needs the file name. Outside a request `after` throws and the handler runs the task now.
// No email is rendered here (no ResendApiKey), so the email package (JSX) is a stub that says so.
const NO_EMAIL =
  "data:text/javascript,export const renderEmail = () => { throw new Error('email rendered in a test') };";
registerHooks({
  resolve: (specifier, ctx, next) =>
    specifier === "@academorix/emails"
      ? { url: NO_EMAIL, shortCircuit: true }
      : next(specifier === "next/server" ? "next/server.js" : specifier, ctx),
});

const { formHandler } = await import("../../src/functions/forms/handler.function.ts");
const { resetRateLimit } = await import("../../src/functions/forms/rate-limit.function.ts");

const saved = { ...process.env };
const realFetch = globalThis.fetch;
const realWarn = console.warn;
beforeEach(() => {
  resetRateLimit();
  delete process.env.ResendApiKey;
  delete process.env.CRM_HANDOFF;
  process.env.NODE_ENV = "development";
  // Nothing here may reach the network.
  globalThis.fetch = () => {
    throw new Error("network used in a test");
  };
  console.warn = () => {};
});
afterEach(() => {
  process.env = { ...saved };
  globalThis.fetch = realFetch;
  console.warn = realWarn;
});

const REF = /^[0-9a-f]{8}$/;

const demo = {
  name: "Sample Person",
  email: "sample@academy.example",
  phone: "",
  academy: "Sample Sports Academy",
  role: "owner",
  size: "50-150",
  country: "United Arab Emirates",
  sports: ["football"],
  message: "",
  consent: true,
};

function post(body, ip = "203.0.113.7") {
  return formHandler("demo")(
    new Request("https://academorix.test/api/forms/demo", {
      method: "POST",
      headers: { "content-type": "application/json", "x-real-ip": ip },
      body: JSON.stringify(body),
    }),
  );
}

test("an accepted request answers 200 with its 8-hex reference", async () => {
  const res = await post(demo);
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.equal(body.ok, true);
  assert.match(body.ref, REF);
});

test("a honeypot hit answers like a real request, with a reference of the same shape", async () => {
  const res = await post({ ...demo, website: "https://spam.example" }, "203.0.113.8");
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.ok, true);
  assert.match(body.ref, REF);
  // Two hits never share a reference.
  const again = await (await post({ ...demo, website: "x" }, "203.0.113.8")).json();
  assert.notEqual(again.ref, body.ref);
});

test("a request the backend keeps for retry (no email key in production) answers 200 with its reference", async () => {
  process.env.NODE_ENV = "production";
  process.env.ACADEMORIX_API_URL = "https://api.academorix.test";
  let sent;
  globalThis.fetch = async (url, init) => {
    sent = { url: String(url), body: JSON.parse(String(init.body)) };
    return new Response("{}", { status: 202 });
  };
  const res = await post(demo, "203.0.113.10");
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.equal(body.ok, true);
  assert.equal(body.delivered, false);
  assert.match(body.ref, REF);
  // The page shows the same reference the backend keeps (and its acknowledgement quotes).
  assert.ok(sent?.url.endsWith("/public/marketing/website-leads"), sent?.url);
  assert.equal(sent.body.ref.slice(0, 8), body.ref);
});

test("an invalid payload answers 400 with field errors and no reference", async () => {
  const res = await post({ ...demo, email: "not an address" }, "203.0.113.9");
  const body = await res.json();
  assert.equal(res.status, 400);
  assert.equal(body.ok, false);
  assert.equal(body.error, "invalid");
  assert.ok(body.errors?.email, "the email field carries its error");
  assert.equal(body.ref, undefined);
});
