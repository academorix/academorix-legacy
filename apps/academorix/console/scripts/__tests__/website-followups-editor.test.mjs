#!/usr/bin/env node
/*
 * Website editor reviewer follow-ups (plan sites-builder-2026-11-12 §3, §7.2, §10), the part that
 * reads the console's editor components and its words: the stale or blocked staged brand, the
 * Publish dialog waiting for the brand to save, Back to classic with an edit waiting, a preview that
 * can't be framed, the words of the publish toasts, and the wiring and README of the preview
 * settings. The part that needs only the editor's model and apps/sites/sites is in
 * website-followups.test.mjs. Wiring is read from the sources.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");
const src = (p) => read(`../../src/components/website/${p}`);
const locale = (lang) =>
  JSON.parse(read(`../../../../../packages/figentra/i18n/assets/lang/${lang}.json`));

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
  const confirm = read(
    "../../../../../packages/platform/web-ui/src/core/overlays/confirm-dialog.tsx",
  );
  // Waiting disables Confirm (ACA-2251 added a second reason, `confirmDisabled`).
  assert.match(confirm, /isDisabled=\{waiting(?: \|\| disabled)?\}/);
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

// --- 4. a preview that can't be framed ------------------------------------------------------------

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

// --- 5. the words of the publish toasts -----------------------------------------------------------

test("the publish toasts have their words in every language", () => {
  hasKeys([
    "console.website.publish.error.aborted",
    "console.website.publish.problem.plan",
    "console.website.publish.problem.stale",
  ]);
});

// --- 6. the preview settings, wired and documented ----------------------------------------------

test("the 'not set up' preview is wired route -> editor -> frame, with its words, and the README documents both", () => {
  // Wired: route -> editor -> frame, and each answer has its own words naming the variable.
  assert.match(src("website-route.tsx"), /previewMissing=\{previewMissing\(/);
  assert.match(src("editor.tsx"), /missing=\{previewMissing \?\? null\}/);
  assert.match(src("preview-frame.tsx"), /console\.website\.preview\.missing\.\$\{missing/);
  const en = locale("en");
  assert.match(en["console.website.preview.missing.apex"], /VITE_SITES_APEX/);
  assert.match(en["console.website.preview.missing.origin"], /VITE_SITES_PREVIEW_ORIGIN/);
  assert.match(en["console.website.preview.missing.slug"], /VITE_SITES_APEX/);
  hasKeys(Object.keys(en).filter((k) => k.startsWith("console.website.preview.missing.")));
  const readme = read("../../README.md");
  assert.match(readme, /\| `VITE_SITES_APEX` \|/);
  assert.match(readme, /\| `VITE_SITES_PREVIEW_ORIGIN` \|/);
});

// (follow-up tests that read the editor components are added above this line)
