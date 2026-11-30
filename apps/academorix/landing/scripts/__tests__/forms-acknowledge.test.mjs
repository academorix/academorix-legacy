/**
 * NL2: the visitor's acknowledgement (src/functions/forms/acknowledge.function.ts) — the page language it is written
 * in, and that nothing the visitor typed but their address goes into it. The subject per locale
 * is the template's (`@academorix/emails` emails.test.tsx, "lead-acknowledged").
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const { buildAcknowledgement, pageLocale, PAGE_LOCALE_HEADER } =
  await import("../../src/functions/forms/acknowledge.function.ts");

test("the page's locale header wins, then the Referer path, then English", () => {
  assert.equal(pageLocale("ar", null), "ar");
  assert.equal(pageLocale("ru", "https://academorix.com/ar/demo"), "ru");
  assert.equal(pageLocale(null, "https://academorix.com/ar/demo"), "ar");
  assert.equal(pageLocale(null, "https://academorix.com/ru/safety"), "ru");
  assert.equal(pageLocale(null, "https://academorix.com/demo"), "en");
  assert.equal(pageLocale(null, null), "en");
  // Anything else a client sends is ignored.
  assert.equal(pageLocale("xx", null), "en");
  // The twelve other site languages are page locales too (their emails are written in English).
  assert.equal(pageLocale("fr", null), "fr");
  assert.equal(pageLocale(null, "https://academorix.com/zh-hans/demo"), "zh-hans");
  assert.equal(pageLocale("<script>", "not a url"), "en");
  assert.equal(pageLocale("en", "https://academorix.com/ar/demo"), "en");
  assert.equal(PAGE_LOCALE_HEADER, PAGE_LOCALE_HEADER.toLowerCase());
});

const demo = {
  name: "Huda Saleh",
  email: "  huda@example.com ",
  phone: "+971500000000",
  academy: "Elite Sports Academy",
  role: "owner",
  size: "51-200",
  country: "AE",
  sports: ["football"],
  message: "Three branches <b>and</b> a waiting list",
  consent: true,
};

test("it carries the address, the kind, our reference and the locale — no free text", () => {
  for (const locale of ["en", "ar", "ru"]) {
    const ack = buildAcknowledgement("demo", demo, "a1b2c3d4", locale);
    assert.deepEqual(ack, {
      to: "huda@example.com",
      template: "lead-acknowledged",
      props: { kind: "demo", reference: "a1b2c3d4", locale },
      idempotencyKey: "ack-demo-a1b2c3d4",
    });
    const props = JSON.stringify(ack.props);
    for (const typed of [demo.name, demo.phone, demo.academy, demo.message, demo.country])
      assert.equal(props.includes(typed), false, `props echo ${typed}`);
  }
});

test("one acknowledgement per submission: the key follows the kind and reference", () => {
  const a = buildAcknowledgement("dpa", { email: "x@example.com" }, "ref00001", "en");
  const b = buildAcknowledgement("dpa", { email: "x@example.com" }, "ref00002", "en");
  const c = buildAcknowledgement("beta", { email: "x@example.com" }, "ref00001", "en");
  assert.notEqual(a.idempotencyKey, b.idempotencyKey);
  assert.notEqual(a.idempotencyKey, c.idempotencyKey);
  assert.equal(
    a.idempotencyKey,
    buildAcknowledgement("dpa", { email: "x@example.com" }, "ref00001", "ar").idempotencyKey,
  );
});

test("no address, no acknowledgement", () => {
  assert.equal(buildAcknowledgement("beta", {}, "ref00001", "en"), null);
  assert.equal(buildAcknowledgement("beta", { email: "   " }, "ref00001", "en"), null);
  assert.equal(buildAcknowledgement("beta", { email: 42 }, "ref00001", "en"), null);
});

test("an Enterprise enquiry is acknowledged with the demo request's copy, under its own key", () => {
  const ack = buildAcknowledgement(
    "enterprise",
    { email: "omar@group.example", organization: "Gulf Sports Group", message: "Hello" },
    "ref00001",
    "ar",
  );
  assert.deepEqual(ack.props, { kind: "demo", reference: "ref00001", locale: "ar" });
  assert.equal(ack.idempotencyKey, "ack-enterprise-ref00001");
  assert.equal(JSON.stringify(ack.props).includes("Gulf Sports Group"), false);
});

test("the contact message and the newsletter sign-up are not acknowledged", () => {
  assert.equal(
    buildAcknowledgement(
      "contact",
      { name: "Huda", email: "huda@example.com", topic: "sales", message: "Hello" },
      "ref00001",
      "en",
    ),
    null,
  );
  assert.equal(
    buildAcknowledgement(
      "newsletter",
      { email: "a@example.com", list: "letter" },
      "ref00001",
      "en",
    ),
    null,
  );
});

test("the Oversight briefing request is not acknowledged by the lead template (a person answers it)", () => {
  assert.equal(
    buildAcknowledgement(
      "oversight",
      { name: "Huda", email: "huda@authority.example", organization: "Authority" },
      "ref00001",
      "en",
    ),
    null,
  );
});
