#!/usr/bin/env node
/*
 * Website editor reviewer follow-ups (plan sites-builder-2026-11-12 §3, §7.2, §10): the stale or
 * blocked staged brand, the Publish dialog waiting for the brand to save, Back to classic with an
 * edit waiting, the preview address, a preview that can't be framed, publish toasts in the
 * member's language, and the preview settings. Behaviour is tested on the model; wiring is read
 * from the sources.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");
const src = (p) => read(`../src/components/website/${p}`);
const locale = (lang) => JSON.parse(read(`../../../packages/figentra/i18n/locales/${lang}.json`));

const hasKeys = (keys) => {
  for (const lang of ["en", "ar", "ru"]) {
    const j = locale(lang);
    for (const k of keys) assert.ok(j[k], `${lang}: ${k}`);
  }
};

// --- 1. a stale or blocked staged brand ---------------------------------------------------------

test("a stale or blocked staged brand: said plainly, with Discard staged brand and Stage again", () => {
  const tab = src("brand-tab.tsx");
  const draft = src("brand-draft.tsx");
  const dialog = src("publish-dialog.tsx");
  // One block, shown in the Brand tab and in the Publish dialog's brand section.
  assert.match(tab, /export function BrandTrouble/);
  assert.match(tab, /b\.stale \|\| b\.publishError/);
  assert.match(tab, /console\.website\.brand\.discardStaged/);
  assert.match(tab, /console\.website\.brand\.restage/);
  assert.match(tab, /if \(b\.stale \|\| b\.publishError\) return <BrandTrouble/);
  // Discard is the existing hook; stage again discards, then stages the live brand on the new base.
  assert.match(draft, /useDiscardThemeDraft/);
  assert.match(draft, /baseVersion: view\.baseVersion/);
  // A brand error from Publish is kept (and the staged copy read again), never dropped.
  assert.match(dialog, /reportPublishError\(r\.result\.brand\.error\)/);
  hasKeys([
    "console.website.brand.discardStaged",
    "console.website.brand.restage",
    "console.website.brand.publishFailed",
    "console.website.brand.publishFailedDetail",
  ]);
});

// --- 2. Confirm waits while the staged brand saves ----------------------------------------------

test("Publish: Confirm is disabled with 'Saving brand…' while the staged brand is not settled", () => {
  const dialog = src("publish-dialog.tsx");
  assert.match(dialog, /brandSettled\(brand\.status\)/);
  assert.match(dialog, /waiting: savingBrand/);
  assert.match(dialog, /if \(savingBrand\) return;/);
  const confirm = read("../src/components/dashboard/crud/confirm-dialog.tsx");
  assert.match(confirm, /isDisabled=\{waiting\}/);
  assert.match(confirm, /!busy && !waiting/);
  hasKeys(["console.website.publish.savingBrand"]);
});

// --- 3. Back to classic cancels the waiting autosave --------------------------------------------

test("Back to classic: saving is paused before the revert, resumed if it is refused", () => {
  const draft = src("use-website-draft.ts");
  // Take offline / Back to the classic site live in going-back.tsx (Publish menu and Settings).
  const drawer = src("going-back.tsx");
  const editor = src("editor.tsx");
  assert.match(draft, /pauseSaves/);
  // Paused: the autosave effect, the leave-the-editor save and Try again all send nothing.
  assert.equal((draft.match(/paused\.current/g) ?? []).length >= 5, true);
  assert.match(draft, /if \(inFlight\.current\) await flying\.current/);
  // The drawer pauses first, then reverts; a refusal resumes.
  assert.ok(drawer.indexOf("await onBeforeRevert?.()") < drawer.indexOf("revert.mutateAsync"));
  assert.match(drawer, /resume\?\.\(\)/);
  assert.match(editor, /onBeforeRevert=\{draft\.pauseSaves\}/);
});

// --- 4. the preview address -----------------------------------------------------------------------

test("the home page preview address has no trailing slash, and the sites route accepts it", async () => {
  const { previewUrl } = await import("../src/components/website/website-model.ts");
  const o = "https://elite.sites.academorix.com";
  assert.equal(previewUrl(o, "tok", "en", "en", "/"), `${o}/~preview/tok`);
  assert.equal(previewUrl(o, "tok", "ar", "en", "/"), `${o}/ar/~preview/tok`);
  assert.equal(previewUrl(o, "tok", "en", "en", "/camps/"), `${o}/~preview/tok/camps`);
  // apps/sites rewrites `/~preview/:token` (no path) as well as `/~preview/:token/:path`.
  const next = read("../../sites/next.config.mjs");
  assert.match(next, /source: "\/_\/~preview\/:token",/);
  // The language prefix is every language of a site (fifteen), written once as LOCALE_ALT.
  assert.match(next, /source: `\/:locale\(\$\{LOCALE_ALT\}\)\/~preview\/:token`,/);
});

// --- 5. a preview that can't be framed ------------------------------------------------------------

test("no 'ready' in time (or a failed mint): the console's own state with Reload preview", () => {
  const frame = src("preview-frame.tsx");
  assert.match(frame, /READY_WITHIN_MS/);
  assert.match(frame, /setTimeout\(\(\) => setTimedOut\(true\), READY_WITHIN_MS\)/);
  assert.match(frame, /const notFramed = timedOut && !ready/);
  assert.match(frame, /console\.website\.preview\.reload/);
  // A fresh token first (the old one may be why), then a fresh frame; a failed mint retries too.
  assert.match(frame, /preview\.renew\(\);\s+setReloads/);
  assert.match(frame, /<ErrorState compact error=\{error\} onRetry=\{reloadPreview\}/);
  hasKeys([
    "console.website.preview.failed",
    "console.website.preview.failedWhy",
    "console.website.preview.reload",
  ]);
});

// --- 6. publish toasts in the member's language ---------------------------------------------------

test("publish toasts: known codes and brand problems are localised, the server text is the detail", async () => {
  const { brandProblem, publishOutcome, publishRefusal } =
    await import("../src/components/website/website-model.ts");
  const say = (key, values) => (values ? `${key} ${JSON.stringify(values)}` : key);
  // Thrown refusals, by code.
  assert.equal(
    publishRefusal({ code: "permission_denied", message: "nope" }, say),
    "console.website.publish.error.permission_denied",
  );
  assert.equal(
    publishRefusal({ code: "aborted", message: "x" }, say),
    "console.website.publish.error.aborted",
  );
  const pre = publishRefusal({ code: "failed_precondition", message: "pages[0]: add a home" }, say);
  assert.match(pre, /error\.failed_precondition/);
  assert.match(pre, /error\.detail .*pages\[0\]: add a home/);
  assert.match(
    publishRefusal({ code: "invalid_argument", message: "bad" }, say),
    /invalid_argument/,
  );
  // Any other code is left to the generic error toast.
  assert.equal(publishRefusal({ code: "unavailable", message: "down" }, say), null);
  assert.equal(publishRefusal(new Error("boom"), say), null);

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
  hasKeys([
    "console.website.publish.error.aborted",
    "console.website.publish.error.detail",
    "console.website.publish.error.failed_precondition",
    "console.website.publish.error.invalid_argument",
    "console.website.publish.error.permission_denied",
    "console.website.publish.problem.plan",
    "console.website.publish.problem.stale",
  ]);
});

// --- 7. the preview settings ----------------------------------------------------------------------

test("the 'not set up' preview names the missing setting, and the README documents both", async () => {
  const { previewMissing } = await import("../src/components/website/website-model.ts");
  assert.equal(previewMissing("elite", "sites.academorix.com", null), null);
  assert.equal(previewMissing("elite", null, null), "apex");
  assert.equal(previewMissing("elite", "..", null), "apex");
  assert.equal(previewMissing("elite", null, "not a url"), "origin");
  assert.equal(previewMissing(null, "sites.academorix.com", null), "slug");
  assert.equal(previewMissing("ev il", "sites.academorix.com", null), "slug");
  assert.equal(previewMissing(null, null, "http://localhost:3010"), null);
  // Wired: route -> editor -> frame, and each answer has its own words naming the variable.
  assert.match(src("website-route.tsx"), /previewMissing=\{previewMissing\(/);
  assert.match(src("editor.tsx"), /missing=\{previewMissing \?\? null\}/);
  assert.match(src("preview-frame.tsx"), /console\.website\.preview\.missing\.\$\{missing/);
  const en = locale("en");
  assert.match(en["console.website.preview.missing.apex"], /VITE_SITES_APEX/);
  assert.match(en["console.website.preview.missing.origin"], /VITE_SITES_PREVIEW_ORIGIN/);
  assert.match(en["console.website.preview.missing.slug"], /VITE_SITES_APEX/);
  hasKeys(Object.keys(en).filter((k) => k.startsWith("console.website.preview.missing.")));
  const readme = read("../README.md");
  assert.match(readme, /\| `VITE_SITES_APEX` \|/);
  assert.match(readme, /\| `VITE_SITES_PREVIEW_ORIGIN` \|/);
});

// (follow-up tests are added above this line)
