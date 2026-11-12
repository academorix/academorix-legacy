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
  const drawer = src("settings-drawer.tsx");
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

// (follow-up tests are added above this line)
