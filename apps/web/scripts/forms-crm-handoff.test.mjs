/**
 * The landing's CRM hand-off (lib/forms/persist.ts): off unless `CRM_HANDOFF` is on, sales forms
 * only, and it carries the edge proof the API needs before it accepts a hand-off at all.
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import "../../../tools/scripts/ts-resolve.mjs";

const { crmHandoffOn, CRM_FORMS, handOffLead } = await import("../lib/forms/persist.ts");

const saved = { ...process.env };
const realFetch = globalThis.fetch;
afterEach(() => {
  process.env = { ...saved };
  globalThis.fetch = realFetch;
});

const demo = {
  name: "Sara Haddad",
  email: "sara@falcons.example",
  phone: "",
  academy: "Falcons",
  role: "owner",
  size: "50-150",
  country: "Bahrain",
  sports: ["football"],
  message: "",
  consent: true,
};

test("off unless CRM_HANDOFF is on", () => {
  assert.equal(crmHandoffOn({}), false);
  assert.equal(crmHandoffOn({ CRM_HANDOFF: "" }), false);
  assert.equal(crmHandoffOn({ CRM_HANDOFF: "off" }), false);
  assert.equal(crmHandoffOn({ CRM_HANDOFF: "on" }), true);
  assert.equal(crmHandoffOn({ CRM_HANDOFF: " TRUE " }), true);
  assert.deepEqual([...CRM_FORMS].sort(), ["demo", "dpa"]);
});

test("nothing is sent while it is off, or for the beta form", async () => {
  const calls = [];
  globalThis.fetch = async (...a) => (calls.push(a), new Response("{}"));
  process.env.ACADEMORIX_API_URL = "https://api.example.test";
  process.env.ACADEMORIX_APP_ENV = "staging";
  delete process.env.CRM_HANDOFF;
  await handOffLead("demo", demo, crypto.randomUUID(), "203.0.113.9", "en");
  process.env.CRM_HANDOFF = "on";
  await handOffLead(
    "beta",
    { name: "B", email: "b@x.example", role: "coach", platforms: ["ios"], consent: true },
    crypto.randomUUID(),
    "203.0.113.9",
    "en",
  );
  assert.equal(calls.length, 0);
});

test("when on: one POST marked emailed, with the edge proof", async () => {
  const calls = [];
  globalThis.fetch = async (url, init) => (calls.push({ url, init }), new Response("{}"));
  process.env.ACADEMORIX_API_URL = "https://api.example.test";
  process.env.ACADEMORIX_APP_ENV = "staging";
  process.env.CRM_HANDOFF = "on";
  process.env.EDGE_WORKER_SHARED_SECRET = "x".repeat(40);
  await handOffLead("demo", demo, crypto.randomUUID(), "unknown", "en");
  assert.equal(calls.length, 1);
  assert.match(String(calls[0].url), /\/public\/marketing\/website-leads$/);
  assert.equal(JSON.parse(calls[0].init.body).emailed, true);
  assert.equal(calls[0].init.headers["X-Academorix-Edge-Proof"], "x".repeat(40));
  assert.equal(calls[0].init.headers["X-Forwarded-For"], undefined);
});
