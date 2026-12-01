#!/usr/bin/env node
/*
 * The editor's publish and unpublish paths, pinned from the sources: Publish and Schedule meet a
 * Beta refusal with a question and a retry on the saved version; Take offline and Back to the
 * classic site ask for a step-up first, keep one idempotency key across a step-up retry, and
 * never show success for a refused call. The pure parts (the checks and the refusal sentences)
 * have their own tests: website-publish.test.mjs and website-publish-refusal.test.mjs.
 * Part of `pnpm test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (p) =>
  readFileSync(new URL(`../../src/components/website/${p}`, import.meta.url), "utf8");
const api = (p) =>
  readFileSync(
    new URL(`../../../../../packages/academorix/api/src/core/react/${p}`, import.meta.url),
    "utf8",
  );
const generated = (p) =>
  readFileSync(
    new URL(`../../../../../packages/academorix/api/src/core/generated/${p}`, import.meta.url),
    "utf8",
  );

const back = read("going-back.tsx");
const refusals = read("use-publish-refusal.tsx");
const editor = read("editor.tsx");

test("Take offline goes through the unpublish hook and says done only when the server did it", () => {
  assert.match(back, /const unpublish = useUnpublishSite\(\);/);
  assert.match(back, /unpublish\.mutateAsync\(\{ idempotencyKey: key \}\)/);
  assert.match(back, /if \(r\.unpublished\) notify\.success\(/);
  // A real failure is shown and rethrown, so the dialog does not close as if it had worked.
  assert.match(back, /notify\.apiError\(e\);\s*throw e;/);
  // ACA-183: the unpublish hook is the generated write (it adds the idempotency key, keeps a given
  // one, and refreshes the marketing reads once settled), re-exported under the name screens import.
  assert.match(
    api("website.tsx"),
    /export \{[^}]*\buseUnpublishSiteMutation as useUnpublishSite\b[^}]*\} from "\.\.\/generated\/hooks\/website-editor";/,
  );
  assert.match(
    generated("hooks/website-editor.ts"),
    /export const useUnpublishSiteMutation = \(options\?: EndpointMutationOptions\) =>\s*useEndpointMutation\(E\.unpublishSite, \(api, input: In<"unpublishSite">\) => api\.unpublishSite\(input\), options\);/,
  );
  assert.match(
    generated("query-keys.ts"),
    /unpublishSite: \{[^}]*invalidates: \[[^\]]*"marketing"[^\]]*\],[^}]*idempotent: true,/,
  );
});

test("both going-back actions ask for a step-up first, unless one was proven a moment ago", () => {
  assert.match(
    back,
    /const way = recentlyConfirmed\(\);\s*if \(way\) setAsk\(\{ what, way \}\);\s*else setStepUp\(what\);/,
  );
});

test("a refused step-up asks again and resends the SAME request key, after forgetting the proof", () => {
  assert.match(back, /if \(needsStepUp\(e\)\) return again\(what, key\);/);
  assert.match(
    back,
    /forgetConfirmation\(\);\s*setAsk\(null\);\s*setAttempt\(\{ what, key \}\);\s*setStepUp\(what\);/,
  );
  // The key is made once per attempt, not once per send.
  assert.match(
    back,
    /The request being sent; its idempotency key stays the same across a step-up retry/,
  );
});

test("Back to the classic site waits for a pending autosave first, and resumes it if the revert fails", () => {
  assert.match(back, /const resume = await onBeforeRevert\?\.\(\);/);
  assert.match(
    back,
    /await revert\.mutateAsync\(\{ idempotencyKey: key \}\);[\s\S]{0,160}onReverted\(\);/,
  );
  assert.match(back, /\} catch \(e\) \{\s*resume\?\.\(\);/);
});

test("a Beta refusal asks the academy, writes betaConfirmed on the draft, waits for the save, then retries", () => {
  assert.match(refusals, /SAVE_WAIT_MS = 20_000/);
  assert.match(
    refusals,
    /refuse: \(e: unknown, retry: \(version: number\) => Promise<unknown>\) => boolean;/,
  );
  assert.match(refusals, /onConfirmBeta: \(locales: SiteLocale\[\]\) => void;/);
  // The editor's confirmation adds the named languages to the draft, in catalogue order, once each.
  assert.match(
    editor,
    /betaConfirmed: inCatalogueOrder\(\[\.\.\.new Set\(\[\.\.\.\(d\.betaConfirmed \?\? \[\]\), \.\.\.locales\]\)\]\)/,
  );
});

test("a refusal the helper does not know goes on to the generic error toast", () => {
  assert.match(refusals, /an error it\s*\n?\s*\* does not know goes on to the generic error toast/);
});
