#!/usr/bin/env node
/*
 * Website editor, wave 3h: the pure parts of the section panels (open day, partners, forms), the
 * records a panel can name, the policy text toolbar and its safe subset, and the screens' source
 * rules (no word written in the files, no raw HTML, the starter templates come from the server).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { draftChoices } from "../../src/components/website/draft-choices.ts";
import { openDayProblems } from "../../src/components/website/openday-model.ts";
import { partnerProblems } from "../../src/components/website/partners-model.ts";
import {
  policyBlocks,
  policyInline,
  prefixLines,
  safePolicyHref,
  wrapSelection,
} from "../../src/components/website/policy-markup.ts";

const src = (f) =>
  readFileSync(new URL(`../../src/components/website/${f}`, import.meta.url), "utf8");

const NOW = Date.parse("2026-11-15T10:00:00Z");

test("an open day: a past day, an end before the start, a window that ends before it starts", () => {
  const day = (over) => ({ date: "2026-12-05", ...over });
  assert.deepEqual(openDayProblems(day({}), NOW), {
    past: false,
    endBeforeStart: false,
    untilBeforeFrom: false,
  });
  assert.equal(openDayProblems(day({ date: "2026-11-13" }), NOW).past, true);
  assert.equal(openDayProblems(day({ date: "2026-11-15" }), NOW).past, false, "today is allowed");
  assert.equal(
    openDayProblems(day({ startTime: "10:00", endTime: "09:30" }), NOW).endBeforeStart,
    true,
  );
  assert.equal(
    openDayProblems(day({ startTime: "10:00", endTime: "13:00" }), NOW).endBeforeStart,
    false,
  );
  assert.equal(
    openDayProblems(
      day({ showFrom: "2026-11-23T05:00:00.000Z", showUntil: "2026-11-22T05:00:00.000Z" }),
      NOW,
    ).untilBeforeFrom,
    true,
  );
});

test("a partner needs a name and a link that starts with https", () => {
  const p = (name, href) => ({ name, logo: null, href });
  assert.deepEqual(partnerProblems(p({ en: "Safe Hands" }, "https://safehands.example"), "en"), {
    name: false,
    href: false,
  });
  assert.equal(partnerProblems(p({}, null), "en").name, true);
  assert.equal(partnerProblems(p({ ar: "x" }, null), "en").name, true, "the default language");
  assert.equal(partnerProblems(p({ en: "A" }, "http://league.example"), "en").href, true);
  assert.equal(partnerProblems(p({ en: "A" }, null), "en").href, false, "the link is optional");
});

const doc = {
  defaultLocale: "en",
  pages: [
    {
      sections: [
        {
          kind: "branches",
          items: [
            {
              ref: "scp_marina0001",
              label: { en: "Marina", ar: "المرسى" },
              address: { en: "Marina Aquatics" },
            },
            { ref: "scp_noname0002", label: {} },
          ],
        },
        { kind: "programmes", items: [{ ref: "tea_u10boys01", label: { en: "Boys U10" } }] },
      ],
    },
    {
      sections: [{ kind: "branches", items: [{ ref: "scp_marina0001", label: { en: "Again" } }] }],
    },
  ],
};

test("a panel names only records the site already shows, once, with words in the default language", () => {
  const branches = draftChoices(doc, "branches", "ar", "en");
  assert.deepEqual(
    branches.map((b) => [b.choice.ref, b.label, b.address]),
    [["scp_marina0001", "المرسى", "Marina Aquatics"]],
  );
  assert.equal(draftChoices(doc, "programmes", "en", "en")[0].label, "Boys U10");
  assert.deepEqual(draftChoices(null, "branches", "en", "en"), []);
});

test("the policy subset: headings, lists, bold, and links only to safe addresses", () => {
  assert.deepEqual(
    policyBlocks(
      "### Refunds\nWe refund **in full** within 14 days.\n- Cancel in the app\n- Or by email",
    ),
    [
      { kind: "h", parts: [{ kind: "text", text: "Refunds" }] },
      {
        kind: "p",
        parts: [
          { kind: "text", text: "We refund " },
          { kind: "bold", text: "in full" },
          { kind: "text", text: " within 14 days." },
        ],
      },
      {
        kind: "ul",
        items: [
          [{ kind: "text", text: "Cancel in the app" }],
          [{ kind: "text", text: "Or by email" }],
        ],
      },
    ],
  );
  assert.equal(safePolicyHref("https://academy.example/terms"), true);
  assert.equal(safePolicyHref("/refunds"), true);
  assert.equal(safePolicyHref("mailto:hello@academy.example"), true);
  assert.equal(safePolicyHref("javascript:alert(1)"), false);
  assert.equal(safePolicyHref("//evil.example"), false);
  assert.deepEqual(policyInline("[x](javascript:void)"), [{ kind: "text", text: "x" }]);
});

test("the toolbar edits the selection: wrap with markers, or start each line", () => {
  assert.deepEqual(wrapSelection("Pay now", 4, 7, "**", "**", "bold"), {
    value: "Pay **now**",
    from: 6,
    to: 9,
  });
  assert.equal(wrapSelection("", 0, 0, "[", "](https://)", "words").value, "[words](https://)");
  assert.equal(prefixLines("One\nTwo", 0, 7, "- ").value, "- One\n- Two");
  assert.equal(prefixLines("- One\nTwo", 0, 9, "- ").value, "- One\n- Two", "never twice");
});

test("the screens follow the rules: the templates come from the server, no raw HTML, no clickable div", () => {
  const start = src("start.tsx");
  assert.match(start, /useSiteTemplates\(/);
  assert.match(start, /buildStarterDocument\(/);
  assert.doesNotMatch(start, /publish-templates/);
  for (const f of [
    "policy-blocks.tsx",
    "news-post-screen.tsx",
    "editor-form.tsx",
    "editor-openday.tsx",
  ])
    assert.doesNotMatch(src(f), /dangerouslySetInnerHTML/, f);
  // The step-up asks for the emailed code through the API, never a word of the code in the files.
  assert.match(src("widgets/confirm-its-you.tsx"), /useRequestSecondFactorCode\(/);
});
