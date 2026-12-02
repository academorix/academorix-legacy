/**
 * The testimonial publishing guard (ACA-124): no quote or logo goes live without a signed consent.
 * Held here:
 *   1. every `testimonials` section in the local snapshot (`LOCAL_DOCS`) has only items that carry a
 *      complete signed consent or `illustrative: true`;
 *   2. `publishableTestimonials` drops an item with neither, a half-filled or future-dated consent,
 *      and keeps a consented item (unlabelled) and an illustrative one (labelled);
 *   3. the `Testimonials` component draws through the guard and shows the "Illustrative" label in words;
 *   4. the Studio schema carries `consent` + `illustrative` with an item-level rule;
 *   5. the publishing checklist sits next to the consent form.
 *
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const APPS = resolve(WEB, "..");
const { LOCAL_DOCS } = await import("../../src/constants/marketing/content/local.constant.ts");
const { hasSignedConsent, isSignedOnValid, publishableTestimonials, testimonialStanding } =
  await import("../../src/functions/marketing/testimonial-consent.function.ts");

const TODAY = new Date("2026-12-01T12:00:00Z");
const words = { quote: "It saves our coaches an hour a day.", name: "Sara A.", role: "Owner" };

/** Every object with `_type: "testimonials"` anywhere under `node`, with a path for messages. */
function testimonialSections(node, path, out = []) {
  if (Array.isArray(node)) {
    node.forEach((v, i) => testimonialSections(v, `${path}[${i}]`, out));
  } else if (node && typeof node === "object") {
    if (node._type === "testimonials") out.push({ path, section: node });
    for (const [k, v] of Object.entries(node)) testimonialSections(v, `${path}.${k}`, out);
  }
  return out;
}

test("every testimonial in the local snapshot has a signed consent or is marked illustrative", () => {
  const found = [];
  for (const [type, docs] of Object.entries(LOCAL_DOCS)) {
    for (const doc of docs) testimonialSections(doc, `${type}:${doc.slug}`, found);
  }
  const blocked = [];
  for (const { path, section } of found) {
    assert.ok(Array.isArray(section.items), `${path}: items is not a list`);
    section.items.forEach((item, i) => {
      if (testimonialStanding(item, new Date()) === "blocked") blocked.push(`${path}.items[${i}]`);
    });
  }
  assert.deepEqual(
    blocked,
    [],
    `testimonials with neither a signed consent nor illustrative: true (see testimonial-publishing-checklist.en.md): ${blocked.join(", ")}`,
  );
});

test("an item with neither consent nor illustrative is never shown", () => {
  assert.equal(testimonialStanding(words, TODAY), "blocked");
  assert.equal(testimonialStanding({ ...words, illustrative: false }, TODAY), "blocked");
  assert.equal(testimonialStanding({ ...words, consent: null }, TODAY), "blocked");
  assert.equal(testimonialStanding(null, TODAY), "blocked");
  assert.deepEqual(publishableTestimonials([words], TODAY), []);
  assert.deepEqual(publishableTestimonials(undefined, TODAY), []);
  assert.deepEqual(publishableTestimonials(null, TODAY), []);
});

test("a half-filled, malformed or future-dated consent is not a consent", () => {
  const bad = [
    { reference: "", signedOn: "2026-11-30" },
    { reference: "  ", signedOn: "2026-11-30" },
    { reference: "ZS", signedOn: "2026-11-30" },
    { reference: "ZS-1042", signedOn: "" },
    { reference: "ZS-1042" },
    { reference: "ZS-1042", signedOn: "30/11/2026" },
    { reference: "ZS-1042", signedOn: "2026-02-30" },
    { reference: "ZS-1042", signedOn: "2026-12-02" },
  ];
  for (const consent of bad) {
    assert.equal(hasSignedConsent(consent, TODAY), false, JSON.stringify(consent));
    assert.equal(testimonialStanding({ ...words, consent }, TODAY), "blocked");
  }
  assert.equal(isSignedOnValid("2026-12-01", TODAY), true, "signed today counts");
  assert.equal(isSignedOnValid("2026-12-02", TODAY), false, "a future day does not");
});

test("a consented item is shown unlabelled, an illustrative one labelled, order kept", () => {
  const consented = { ...words, consent: { reference: "ZS-1042", signedOn: "2026-11-30" } };
  const sample = { ...words, quote: "An invented example.", illustrative: true };
  const blocked = { ...words, quote: "No consent yet." };
  const shown = publishableTestimonials([blocked, consented, sample], TODAY);
  assert.deepEqual(
    shown.map((s) => [s.item.quote, s.illustrative]),
    [
      [consented.quote, false],
      [sample.quote, true],
    ],
  );
  // Illustrative wins over a consent record, so the label is never dropped from an illustration.
  assert.equal(
    testimonialStanding({ ...sample, consent: consented.consent }, TODAY),
    "illustrative",
  );
  // An empty quote is never drawn, whatever it carries.
  assert.equal(testimonialStanding({ ...sample, quote: " " }, TODAY), "blocked");
});

test("the Testimonials component draws through the guard and labels illustrations in words", () => {
  const src = readFileSync(resolve(WEB, "src/components/land/sections/core.tsx"), "utf8");
  const start = src.indexOf("export function Testimonials(");
  assert.ok(start > 0, "Testimonials component not found");
  const body = src.slice(start, src.indexOf("\nexport function", start + 1));
  assert.match(body, /publishableTestimonials\(section\.items\)/);
  assert.doesNotMatch(body, /section\.items\.map\(/, "items must not be drawn around the guard");
  assert.match(body, /labels\.library\.illustrative/);
  assert.match(body, /<Status kind="sample"/);
});

test("the Studio schema holds consent and illustrative with an item rule", () => {
  const src = readFileSync(
    resolve(APPS, "cms/src/constants/schema-types/sections/core.constant.ts"),
    "utf8",
  );
  const start = src.indexOf('export const testimonials = defineSection("testimonials"');
  assert.ok(start > 0, "testimonials section not found in the Studio schema");
  const body = src.slice(start, src.indexOf("\nexport const", start + 1));
  for (const field of ['"illustrative"', 'name: "consent"', '"reference"', 'name: "signedOn"'])
    assert.ok(body.includes(field), `${field} missing from the Studio testimonial`);
  assert.match(body, /testimonialConsentRule/);
});

test("the publishing checklist sits next to the consent form", () => {
  const legal = resolve(APPS, "docs/src/internal/policies/legal");
  assert.ok(existsSync(resolve(legal, "testimonial-consent.en.md")));
  const checklist = resolve(legal, "testimonial-publishing-checklist.en.md");
  assert.ok(existsSync(checklist), "testimonial-publishing-checklist.en.md is missing");
  assert.match(readFileSync(checklist, "utf8"), /ACA-124/);
});
