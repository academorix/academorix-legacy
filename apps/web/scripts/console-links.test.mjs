/**
 * Console links from the Arabic and Russian landing carry `lang=<locale>` (the console saves it
 * as the language choice), the click-time UTM decoration keeps it, and the WhatsApp chat link
 * is built only when a number is set.
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../tools/scripts/ts-resolve.mjs";

process.env.NEXT_PUBLIC_CONSOLE_URL = "https://app.example.test/";
const { resolveHref, whatsappHref } = await import("../lib/marketing/site.ts");
const { localizeHrefs } = await import("../lib/i18n/content.ts");
const { createAttributionStore } =
  await import("../../../packages/figentra/analytics/src/web/attribution.ts");
const { memoryConsentStorage } =
  await import("../../../packages/figentra/analytics/src/core/consent.ts");

test("English console links are unchanged", () => {
  assert.equal(resolveHref("console:/sign-up"), "https://app.example.test/sign-up");
  assert.equal(resolveHref("console:/", "en"), "https://app.example.test");
});

test("Arabic and Russian console links add lang, keeping the query and hash", () => {
  assert.equal(resolveHref("console:/sign-up", "ar"), "https://app.example.test/sign-up?lang=ar");
  assert.equal(
    resolveHref("console:/sign-up?plan=pro", "ru"),
    "https://app.example.test/sign-up?plan=pro&lang=ru",
  );
  assert.equal(resolveHref("console:/", "ar"), "https://app.example.test?lang=ar");
  assert.equal(
    resolveHref("console:/sign-up#top", "ar"),
    "https://app.example.test/sign-up?lang=ar#top",
  );
  assert.equal(resolveHref("/pricing", "ar"), "/pricing");
});

test("localized content hrefs carry lang on the Arabic site", () => {
  const out = localizeHrefs({ cta: { href: "console:/sign-up?plan=starter" } }, "ar");
  assert.equal(out.cta.href, "https://app.example.test/sign-up?plan=starter&lang=ar");
});

test("UTM decoration keeps lang and plan", () => {
  const utm = createAttributionStore({ storage: memoryConsentStorage() });
  utm.capture("?utm_source=instagram&utm_campaign=launch");
  const url = new URL(utm.decorate(resolveHref("console:/sign-up?plan=pro", "ar")));
  assert.equal(url.searchParams.get("lang"), "ar");
  assert.equal(url.searchParams.get("plan"), "pro");
  assert.equal(url.searchParams.get("utm_source"), "instagram");
  assert.equal(url.searchParams.get("utm_campaign"), "launch");
});

test("WhatsApp link: digits only, encoded message, nothing without a number", () => {
  assert.equal(
    whatsappHref("+971 50 000-0000", "هلا Academorix"),
    `https://wa.me/971500000000?text=${encodeURIComponent("هلا Academorix")}`,
  );
  assert.equal(whatsappHref(undefined, "Hi"), null);
  assert.equal(whatsappHref("  ", "Hi"), null);
});
