#!/usr/bin/env node
/*
 * Website editor reviewer follow-ups (plan sites-builder-2026-11-12 §7.2, §10), the part that needs
 * only the editor's model (website-model.ts) and apps/sites/renderer: the preview address, publish toasts in
 * the member's language, and the preview settings. Behaviour is tested on the model; wiring is read
 * from the sources. The follow-ups that read the console's editor components (the staged brand, the
 * Publish dialog, Back to classic, the preview frame and its wiring) are in
 * website-followups-editor.test.mjs, so this file holds without those components.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");

// --- the preview address ---------------------------------------------------------------------------

test("the home page preview address has no trailing slash, and the sites route accepts it", async () => {
  const { previewUrl } = await import("../../src/components/website/website-model.ts");
  const o = "https://elite.sites.academorix.com";
  assert.equal(previewUrl(o, "tok", "en", "en", "/"), `${o}/~preview/tok`);
  assert.equal(previewUrl(o, "tok", "ar", "en", "/"), `${o}/ar/~preview/tok`);
  assert.equal(previewUrl(o, "tok", "en", "en", "/camps/"), `${o}/~preview/tok/camps`);
  // apps/sites/renderer rewrites `/~preview/:token` (no path) as well as `/~preview/:token/:path`.
  const next = read("../../../../sites/renderer/next.config.mjs");
  assert.match(next, /source: "\/_\/~preview\/:token",/);
  // The language prefix is every language of a site (fifteen), written once as LOCALE_ALT.
  assert.match(next, /source: `\/:locale\(\$\{LOCALE_ALT\}\)\/~preview\/:token`,/);
});

// --- publish toasts in the member's language -------------------------------------------------------

test("publish toasts: brand problems are localised; a refusal never shows the server's text", async () => {
  const { brandProblem, publishOutcome } =
    await import("../../src/components/website/website-model.ts");
  const say = (key, values) => (values ? `${key} ${JSON.stringify(values)}` : key);
  // Thrown refusals are classified by code in publish-refusal.ts (website-publish-refusal.test.mjs).
  const model = readFileSync(
    new URL("../../src/components/website/website-model.ts", import.meta.url),
    "utf8",
  );
  assert.equal(/Detail from the server|publish\.error\.detail/.test(model), false);

  // The brand half: the known English sentences become a localised reason.
  const stale = "The brand changed on the Branding page after it was staged — review it";
  assert.equal(brandProblem(stale), "stale");
  assert.equal(brandProblem("Academy branding is not included in this academy's plan"), "plan");
  assert.equal(brandProblem("The brand couldn't be applied"), "other");
  const o = publishOutcome({ site: "ok", brand: { error: stale } }, say);
  assert.equal(o.tone, "warning");
  assert.match(o.message, /publish\.problem\.stale/);
  assert.equal(o.message.includes("Branding page"), false);
  // Site not published because of the brand: the brand's reason, not the server's English.
  const none = publishOutcome(
    { site: { error: "Not published, the brand couldn't be applied: x" }, brand: { error: stale } },
    say,
  );
  assert.equal(none.tone, "danger");
  assert.match(none.message, /publish\.problem\.stale/);
  // An unknown brand error is shown as it came (the fallback).
  assert.match(
    publishOutcome({ site: "ok", brand: { error: "Weird thing" } }, say).message,
    /Weird thing/,
  );
});

// --- the preview settings --------------------------------------------------------------------------

test("the 'not set up' preview names the missing setting", async () => {
  const { previewMissing } = await import("../../src/components/website/website-model.ts");
  assert.equal(previewMissing("elite", "sites.academorix.com", null), null);
  assert.equal(previewMissing("elite", null, null), "apex");
  assert.equal(previewMissing("elite", "..", null), "apex");
  assert.equal(previewMissing("elite", null, "not a url"), "origin");
  assert.equal(previewMissing(null, "sites.academorix.com", null), "slug");
  assert.equal(previewMissing("ev il", "sites.academorix.com", null), "slug");
  assert.equal(previewMissing(null, null, "http://localhost:3010"), null);
});

// (follow-up tests that need only the model and apps/sites/renderer are added above this line)
