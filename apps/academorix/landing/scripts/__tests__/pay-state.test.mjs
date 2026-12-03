/**
 * The states of the card step of `/pay/<token>`, pinned without the money module: this file imports
 * only `src/functions/pay/state.function.ts` and reads the copy table and the form as source, so it runs on a box where
 * `@academorix/domain` is not built (`pay-route.test.mjs` imports `money.ts` and needs it).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(join(WEB, ...p), "utf8");
const { cardStep, payEndArt, payState } = await import("../../src/functions/pay/state.function.ts");

test("the card step: a missing key is not set up, a failed load has a retry, the rest waits or works", () => {
  const on = { configured: true, failed: false, mounted: false };
  assert.equal(cardStep(on), "loading");
  assert.equal(cardStep({ ...on, mounted: true }), "ready");
  assert.equal(cardStep({ ...on, failed: true }), "loadFailed");
  // No key is a build fact a retry cannot fix; it outranks a failed load.
  assert.equal(cardStep({ ...on, configured: false }), "notSetUp");
  assert.equal(cardStep({ configured: false, failed: true, mounted: false }), "notSetUp");
});

test("every card-step word exists in en, ar and ru, in the language's own script", () => {
  const route = read("src", "components", "pay", "pay-route.tsx");
  const keys = [
    "failed",
    "confirmUnknown",
    "loadFailedTitle",
    "loadFailedBody",
    "retry",
    "notSetUpTitle",
    "notSetUpBody",
    "cardLabel",
    "loading",
    "secure",
  ];
  const table = route.slice(route.indexOf("const PAY_LABELS"), route.indexOf("type Params"));
  const at = (l) => table.indexOf(`\n  ${l}: {`);
  const cut = { en: [at("en"), at("ar")], ar: [at("ar"), at("ru")], ru: [at("ru"), table.length] };
  const text = {};
  for (const l of Object.keys(cut)) {
    text[l] = table.slice(...cut[l]);
    for (const k of keys) assert.match(text[l], new RegExp(`\\b${k}:`), `${l}.${k}`);
  }
  const line = (l) => text[l].match(/confirmUnknown:\s*"([^"]+)"/)[1];
  assert.match(line("ar"), /[؀-ۿ]{3,}/);
  assert.match(line("ru"), /[Ѐ-ӿ]{3,}/);
  // The line guesses nothing: no "paid" or "failed", no exclamation mark, no em dash.
  const en = line("en");
  assert.match(en, /could not confirm/i);
  assert.equal(/paid|failed|didn't go through|declined|!|—/i.test(en), false);
  assert.equal(/!|—/.test(line("ar") + line("ru")), false);
});

test("the card form never sticks: any load throw ends in the retry, a throwing confirm is neutral", () => {
  const form = read("src", "components", "pay", "pay-form.tsx");
  // Stripe.js blocked or offline, no intent, or bad JSON: the error notice with a retry.
  assert.match(form, /onError=\{\(\) => setLoadFailed\(true\)\}/);
  const loader = form.slice(form.indexOf("void (async () => {"), form.indexOf("return () => {"));
  assert.match(
    loader,
    /try \{[\s\S]*res\.json\(\)[\s\S]*\} catch \{\s*if \(!cancelled\) setLoadFailed\(true\)/,
  );
  assert.match(form, /step === "loadFailed"/);
  assert.match(form, /<PayNotice tone="error" title=\{labels\.loadFailedTitle\}>/);
  assert.match(form, /window\.location\.reload\(\)/);
  // The retry takes focus; so does the alert region once the payer pressed Pay.
  assert.match(form, /autoFocus/);
  assert.match(form, /tabIndex=\{-1\}/);
  assert.match(form, /role="alert"/);
  // confirmPayment that throws may have reached Stripe: neither paid nor failed, pending always clears.
  const pay = form.slice(form.indexOf("async function pay()"), form.indexOf("const step ="));
  assert.match(
    pay,
    /catch \{[\s\S]*setError\(labels\.confirmUnknown\)[\s\S]*\} finally \{\s*setPending\(false\)/,
  );
  assert.equal(/catch \{[^}]*labels\.failed/.test(pay), false, "the catch does not guess");
  // The pay button is disabled until the card form is mounted (and after a confirmation that threw,
  // ACA-1469), and only pending while it confirms.
  assert.match(form, /isDisabled=\{step !== "ready" \|\| unknown\}/);
  assert.match(form, /isPending=\{pending\}/);
});

test("every end state of the link draws a brand illustration above the strip; the card step draws none (ACA-3885)", () => {
  // ui.md: paid and a gone link are full-page states, so each carries a drawing from the set.
  assert.equal(payEndArt(payState("succeeded", false), false), "pennant-win");
  assert.equal(payEndArt(payState("processing", true), true), "payment");
  assert.equal(payEndArt(payState("succeeded", true), true), "payment");
  assert.equal(payEndArt(payState(null, false), false), "error");
  // An unknown return on a live link may have charged: the neutral drawing, never the failure one.
  assert.equal(payEndArt(payState("weird", true), true), "payment");
  // An unknown return on a dead link reads as gone, like its strip.
  assert.equal(payEndArt(payState("weird", false), false), "error");
  // The card step is on the page: no drawing.
  assert.equal(payEndArt(payState(null, true), true), null);
  assert.equal(payEndArt(payState("failed", true), true), null);
  // Only drawings already in the brand set (no new art).
  const set = read(
    "..",
    "..",
    "..",
    "packages",
    "academorix",
    "brand",
    "src",
    "core",
    "illustrations.ts",
  );
  for (const name of ["pennant-win", "payment", "error"])
    assert.match(set, new RegExp(`\\n\\s*"?${name}"?: \\{`), name);
  // The page draws the chosen one, decorative, above the strip.
  const open = read("src", "components", "pay", "pay-open.tsx");
  assert.match(open, /const art = payEndArt\(state, display !== null\)/);
  assert.match(open, /aria-hidden="true"[\s\S]*<BrandIllustration name=\{art\} \/>/);
});
