#!/usr/bin/env node
/*
 * Website editor, wave 3j: the server's refusals in the member's words (a policy problem, the app
 * section with every switch off), the app section's switches, and the panels' source rules.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { policyProblemOf } from "../../src/components/website/policy-markup.ts";
import { siteReason } from "../../src/components/website/website-model.ts";

const src = (f) =>
  readFileSync(new URL(`../../src/components/website/${f}`, import.meta.url), "utf8");

test("a refused policy names its problem, whichever way the server words it", () => {
  assert.equal(policyProblemOf(new Error("policy: link_unsafe")), "link_unsafe");
  assert.equal(
    policyProblemOf({ message: "the text must be written in all three languages: bold_unclosed" }),
    "bold_unclosed",
  );
  assert.equal(policyProblemOf({ message: "heading_unsupported" }), "heading_unsupported");
  assert.equal(policyProblemOf(new Error("something else entirely")), null);
  assert.equal(policyProblemOf(null), null);
  assert.equal(policyProblemOf({ message: 5 }), null);
});

test("the app section with every switch off is said in the member's language", () => {
  const say = (key) => `<${key}>`;
  assert.equal(
    siteReason(
      "sections[3]: turn on a badge or the QR code, families need a way to get the app",
      say,
    ),
    "<console.website.publish.problem.appSwitches>",
  );
  assert.equal(siteReason("sections[1].title: required", say), "sections[1].title: required");
});

test("the panels read the server's switches and fields, never a word of their own", () => {
  const app = src("editor-appsection.tsx");
  assert.match(app, /SITE_APP_SECTION_SWITCHES\.every/, "all three off is said in the panel");
  assert.match(app, /app\?\.status === "ended"/, "the add-on that ended is a state of its own");
  assert.match(src("editor-app.tsx"), /status === "ended"/);
  assert.match(src("editor-downloads.tsx"), /SITE_BLOCK_LIMITS\.downloadLabel/);
  assert.match(src("editor-form.tsx"), /registerReady/);
  assert.match(src("editor-partners.tsx"), /PictogramPicker/);
  assert.match(src("editor-openday.tsx"), /FieldWarning/, "a past day is a warning, not a refusal");
  assert.doesNotMatch(src("hub-domain.tsx"), /idempotencyKey/, "the hooks add the key themselves");
});

test("the news toolbar holds italic, lists, a quote and the style menu", () => {
  const bar = src("news-rich-text.tsx");
  for (const command of ["italic", "bulletList", "orderedList", "blockquote"])
    assert.match(bar, new RegExp(`command="${command}"`));
  assert.match(bar, /StyleMenu/);
  assert.match(src("news-post-screen.tsx"), /topicFilter/, "a topic opens its posts");
});
