/**
 * The landing's CRM hand-off (src/functions/forms/persist.function.ts): on by default only when `ACADEMORIX_APP_ENV`
 * is production (the environment decides, never a region), otherwise off unless `CRM_HANDOFF` is on;
 * sales forms only, and it carries the edge proof the API needs before it accepts a hand-off at all.
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const { backendLead, crmHandoffOn, CRM_FORMS, handOffLead } =
  await import("../../src/functions/forms/persist.function.ts");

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

test("off unless CRM_HANDOFF is on, except production where it is on by default", () => {
  assert.equal(crmHandoffOn({}), false);
  assert.equal(crmHandoffOn({ CRM_HANDOFF: "" }), false);
  assert.equal(crmHandoffOn({ CRM_HANDOFF: "off" }), false);
  assert.equal(crmHandoffOn({ CRM_HANDOFF: "on" }), true);
  assert.equal(crmHandoffOn({ CRM_HANDOFF: " TRUE " }), true);
  // The owner's rule (20 Nov): on from day 1: unset or empty means ON in production, off elsewhere,
  // and an explicit value wins in either direction. Only the app environment decides.
  assert.equal(crmHandoffOn({ ACADEMORIX_APP_ENV: "production" }), true);
  assert.equal(crmHandoffOn({ ACADEMORIX_APP_ENV: " Prod " }), true);
  assert.equal(crmHandoffOn({ ACADEMORIX_APP_ENV: "production", CRM_HANDOFF: "" }), true);
  assert.equal(crmHandoffOn({ ACADEMORIX_APP_ENV: "production", CRM_HANDOFF: "off" }), false);
  assert.equal(crmHandoffOn({ ACADEMORIX_APP_ENV: "staging" }), false);
  assert.equal(crmHandoffOn({ ACADEMORIX_APP_ENV: "staging", CRM_HANDOFF: "on" }), true);
  assert.equal(crmHandoffOn({ ACADEMORIX_APP_ENV: "development" }), false);
  assert.equal(crmHandoffOn({ ACADEMORIX_APP_ENV: "" }), false);
  assert.deepEqual([...CRM_FORMS].sort(), ["demo", "dpa", "enterprise"]);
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

const enterprise = {
  name: "Omar Nasser",
  email: "omar@group.example",
  organization: "Gulf Sports Group",
  role: "official",
  academies: "authority",
  message: "Twelve academies under one federation.",
  consent: true,
};

test("an Enterprise enquiry goes to the backend as a demo lead, in the demo lead's fields", () => {
  const lead = backendLead("enterprise", enterprise);
  assert.equal(lead.kind, "demo");
  assert.deepEqual(lead.values, {
    form: "Enterprise enquiry",
    name: "Omar Nasser",
    email: "omar@group.example",
    academy: "Gulf Sports Group",
    role: "Federation or authority official",
    size: "A federation or authority",
    plan: "enterprise",
    message: "Twelve academies under one federation.",
    consent: true,
  });
  // The other forms pass through unchanged.
  assert.deepEqual(backendLead("demo", demo), { kind: "demo", values: demo });
});

test("when on: an Enterprise hand-off posts kind demo with the mapped fields", async () => {
  const calls = [];
  globalThis.fetch = async (url, init) => (calls.push({ url, init }), new Response("{}"));
  process.env.ACADEMORIX_API_URL = "https://api.example.test";
  process.env.ACADEMORIX_APP_ENV = "staging";
  process.env.CRM_HANDOFF = "on";
  process.env.EDGE_WORKER_SHARED_SECRET = "x".repeat(40);
  await handOffLead("enterprise", enterprise, crypto.randomUUID(), "unknown", "ar");
  assert.equal(calls.length, 1);
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.kind, "demo");
  assert.equal(body.emailed, true);
  assert.equal(body.locale, "ar");
  assert.equal(body.email, "omar@group.example");
  const names = body.fields.map((f) => f.name);
  assert.deepEqual(names, ["form", "name", "email", "academy", "role", "size", "plan", "message"]);
  assert.equal(names.includes("consent"), false);
  assert.equal(names.includes("organization"), false);
});

const contact = {
  name: "Huda Saleh",
  email: "huda@example.com",
  topic: "family-help",
  message: "My son's pickup code did not arrive.",
};

test("the contact message and the newsletter sign-up never reach the backend or the CRM", async () => {
  assert.equal(CRM_FORMS.includes("contact"), false);
  assert.equal(CRM_FORMS.includes("newsletter"), false);
  assert.equal(backendLead("contact", contact), null);
  assert.equal(backendLead("newsletter", { email: "a@example.com", list: "letter" }), null);
  const calls = [];
  globalThis.fetch = async (...a) => (calls.push(a), new Response("{}"));
  process.env.ACADEMORIX_API_URL = "https://api.example.test";
  process.env.ACADEMORIX_APP_ENV = "staging";
  process.env.CRM_HANDOFF = "on";
  process.env.EDGE_WORKER_SHARED_SECRET = "x".repeat(40);
  await handOffLead("contact", contact, crypto.randomUUID(), "unknown", "en");
  await handOffLead(
    "newsletter",
    { email: "a@example.com", list: "releases" },
    crypto.randomUUID(),
    "unknown",
    "en",
  );
  const { persistLead } = await import("../../src/functions/forms/persist.function.ts");
  // The fallback when the team email fails keeps nothing either.
  assert.equal(await persistLead("contact", contact, crypto.randomUUID(), "unknown", "en"), false);
  assert.equal(calls.length, 0);
});

test("the Oversight briefing request is email only: never the backend, never the CRM", async () => {
  const request = {
    name: "Huda Al Mansoori",
    email: "huda@authority.example",
    organization: "Sports Authority",
    role: "licensing",
    scope: "one-office",
    message: "We would like a briefing.",
    consent: true,
  };
  assert.equal(CRM_FORMS.includes("oversight"), false);
  assert.equal(backendLead("oversight", request), null);
  const calls = [];
  globalThis.fetch = async (...a) => (calls.push(a), new Response("{}"));
  process.env.ACADEMORIX_API_URL = "https://api.example.test";
  process.env.ACADEMORIX_APP_ENV = "staging";
  process.env.CRM_HANDOFF = "on";
  process.env.EDGE_WORKER_SHARED_SECRET = "x".repeat(40);
  await handOffLead("oversight", request, crypto.randomUUID(), "unknown", "en");
  const { persistLead } = await import("../../src/functions/forms/persist.function.ts");
  assert.equal(
    await persistLead("oversight", request, crypto.randomUUID(), "unknown", "en"),
    false,
  );
  assert.equal(calls.length, 0, "nothing of an official's request leaves for the backend");
});
