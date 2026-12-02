import assert from "node:assert/strict";
import { test } from "node:test";

import type { WebsitePageVersion, WebsitePublishPreview } from "@academorix/api";

import {
  blockingFailures,
  canPublishNow,
  canRestore,
  failedChecks,
  fieldsText,
  historyKind,
  isSafeOrigin,
  previewUrl,
  sectionsTouched,
  staysAsIs,
} from "../page-detail.function.ts";

const preview = (over: Partial<WebsitePublishPreview> = {}): WebsitePublishPreview => ({
  docType: "page",
  slug: "pricing",
  locales: ["ru"],
  changes: [
    {
      locale: "ru",
      sectionKey: "picker",
      sectionLabel: "Plan picker",
      change: "changed",
      words: 14,
    },
    { locale: "ru", sectionKey: "faq", sectionLabel: "Questions", change: "added", words: 3 },
  ],
  checks: [
    { id: "links", ok: true, blocking: true, problems: [] },
    {
      id: "required",
      ok: false,
      blocking: true,
      problems: [
        {
          locale: "ru",
          sectionKey: "x",
          sectionLabel: "X",
          code: "missing_field",
          subject: "title",
        },
      ],
    },
    { id: "languages", ok: false, blocking: false, problems: [] },
  ],
  canPublish: false,
  unchanged: ["en", "ar"],
  ...over,
});

test("the preview address joins the origin and the language path", () => {
  assert.equal(
    previewUrl("https://academorix.com/", "/ar/pricing"),
    "https://academorix.com/ar/pricing",
  );
  assert.equal(
    previewUrl("https://academorix.com", "pricing", { theme: "dark" }),
    "https://academorix.com/pricing?theme=dark",
  );
  assert.equal(isSafeOrigin("https://academorix.com"), true);
  assert.equal(isSafeOrigin("http://localhost:3150"), true);
  assert.equal(isSafeOrigin("http://evil.example"), false);
  assert.equal(isSafeOrigin("javascript:alert(1)"), false);
});

test("failed checks list blocking ones first and count them", () => {
  const p = preview();
  assert.deepEqual(
    failedChecks(p).map((c) => c.id),
    ["required", "languages"],
  );
  assert.equal(blockingFailures(p), 1);
});

test("the summary counts sections touched and what stays as is", () => {
  const p = preview();
  assert.equal(sectionsTouched(p.changes), 2);
  assert.deepEqual(staysAsIs(p), [
    "en",
    "ar",
    "hi",
    "ur",
    "bn",
    "ml",
    "fil",
    "fa",
    "zh-hans",
    "fr",
    "es",
    "pt-br",
    "de",
    "tr",
  ]);
});

test("publish needs the server's yes, a language to publish and the capability", () => {
  assert.equal(canPublishNow(preview({ canPublish: true }), true), true);
  assert.equal(canPublishNow(preview({ canPublish: true }), false), false);
  assert.equal(canPublishNow(preview({ canPublish: false }), true), false);
  assert.equal(canPublishNow(preview({ canPublish: true, locales: [] }), true), false);
});

test("history: only a restorable live copy, for an operator who may write", () => {
  const v = (over: Partial<WebsitePageVersion> = {}): WebsitePageVersion => ({
    revision: "r1",
    locale: "en",
    action: "published",
    fields: ["hero", "seo", "faq", "cta", "extra"],
    at: "2026-11-11T10:20:00.000Z",
    by: null,
    version: 14,
    restorable: true,
    ...over,
  });
  assert.equal(canRestore(v(), true), true);
  assert.equal(canRestore(v(), false), false);
  assert.equal(canRestore(v({ restorable: false }), true), false);
  assert.equal(canRestore(v({ action: "draft_saved" }), true), false);
  assert.equal(historyKind(v({ action: "restored" })), "restored");
  assert.equal(fieldsText(v()), "hero, seo, faq, cta +1");
});
