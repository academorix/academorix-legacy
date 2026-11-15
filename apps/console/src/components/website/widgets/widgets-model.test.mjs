#!/usr/bin/env node
/*
 * Website widgets in the console (study 03-embed-widgets §12): the pure model behind the set-up
 * drawer. Run with the console's runner:
 *   node scripts/run-node-tests.mjs src/components/website/widgets/widgets-model.test.mjs
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  codeText,
  draftFrom,
  DEFAULT_DRAFT,
  fallbackUrl,
  frameMessage,
  frameUrl,
  hostOf,
  isReadyWidget,
  sectionOf,
  siteLocales,
  snippetParts,
  stepIndex,
  stepStates,
  STEPS,
  testPageUrl,
  WIDGET_IDS,
} from "./widgets-model.ts";

const ORIGIN = "https://elitesports.sites.academorix.com";

test("the eight widgets of the board, five of them ready (the form widgets and results are Coming)", () => {
  assert.equal(WIDGET_IDS.length, 8);
  assert.deepEqual(
    WIDGET_IDS.filter((id) => isReadyWidget(id)),
    ["trial", "timetable", "open-day", "branches", "programmes"],
  );
  for (const id of ["register", "enquiry", "results"]) assert.equal(isReadyWidget(id), false);
});

test("a stored draft is read field by field; anything unknown falls back", () => {
  assert.deepEqual(draftFrom(null), DEFAULT_DRAFT);
  assert.deepEqual(
    draftFrom({ widget: "register", look: "compact", mode: "popup", theme: "dark", lang: "fr" }),
    { ...DEFAULT_DRAFT, look: "compact", theme: "dark" },
  );
});

test("six steps, with done, current and upcoming", () => {
  assert.equal(STEPS.length, 6);
  assert.equal(stepIndex("code"), 4);
  assert.equal(stepIndex("nope"), 0);
  assert.deepEqual(stepStates(2), ["done", "done", "current", "upcoming", "upcoming", "upcoming"]);
});

test("the code: loader on the site address, the element, no key, the fallback link escaped", () => {
  const parts = snippetParts({
    origin: ORIGIN,
    draft: { widget: "trial", look: "card", mode: "inline", theme: "auto", lang: "auto" },
    fallbackHref: fallbackUrl(ORIGIN, "/trial", "auto", "en"),
    fallbackText: 'Book a free trial at "Elite" <Sports> & Co',
  });
  const code = codeText(parts);
  assert.equal(
    code,
    `<script async src="${ORIGIN}/embed/v1/loader.js"></script>\n\n` +
      `<academorix-trial theme="auto" lang="auto">\n` +
      `  <a href="${ORIGIN}/trial">\n` +
      `    Book a free trial at &quot;Elite&quot; &lt;Sports&gt; &amp; Co</a>\n` +
      `</academorix-trial>`,
  );
  assert.doesNotMatch(code, /data-key/);
});

test("the code writes look and mode only when they differ from the loader's defaults", () => {
  const code = codeText(
    snippetParts({
      origin: ORIGIN,
      draft: { widget: "timetable", look: "compact", mode: "button", theme: "dark", lang: "ar" },
      fallbackHref: `${ORIGIN}/ar/timetable`,
      fallbackText: "Timetable",
    }),
  );
  assert.match(code, /<academorix-timetable look="compact" theme="dark" lang="ar" mode="button">/);
});

test("the fallback link: the page with the section, the language prefix off the default", () => {
  assert.equal(fallbackUrl(ORIGIN, "/trial", "auto", "en"), `${ORIGIN}/trial`);
  assert.equal(fallbackUrl(ORIGIN, "/trial", "ar", "en"), `${ORIGIN}/ar/trial`);
  assert.equal(fallbackUrl(ORIGIN, "/trial", "en", "en"), `${ORIGIN}/trial`);
  assert.equal(fallbackUrl(ORIGIN, "/", "auto", "en"), `${ORIGIN}/`);
  assert.equal(fallbackUrl(ORIGIN, null, "ru", "ar"), `${ORIGIN}/ru`);
});

test("the preview frame address and its messages", () => {
  const url = frameUrl({
    origin: ORIGIN,
    widget: "programmes",
    look: "plain",
    theme: "dark",
    lang: "ar",
    defaultLocale: "en",
    id: "console1",
  });
  assert.equal(url, `${ORIGIN}/ar/~embed/programmes?v=1&look=plain&theme=dark&id=console1`);
  const ok = { source: "academorix-embed", v: 1, id: "console1" };
  assert.deepEqual(frameMessage({ ...ok, type: "ready" }, "console1"), { type: "ready" });
  assert.deepEqual(frameMessage({ ...ok, type: "resize", height: 9999.2 }, "console1"), {
    type: "resize",
    height: 4000,
  });
  assert.equal(frameMessage({ ...ok, type: "ready" }, "other"), null);
  assert.equal(frameMessage({ ...ok, v: 2, type: "ready" }, "console1"), null);
  assert.equal(frameMessage("ready", "console1"), null);
  assert.equal(hostOf(ORIGIN), "elitesports.sites.academorix.com");
});

test("the test page: the widget's own page, no frame id, the language off the default only", () => {
  const draft = { widget: "trial", look: "compact", mode: "button", theme: "auto", lang: "auto" };
  assert.equal(
    testPageUrl(ORIGIN, draft, "en"),
    `${ORIGIN}/~embed/trial?v=1&look=compact&theme=auto`,
  );
  assert.equal(
    testPageUrl(ORIGIN, { ...draft, lang: "ru", theme: "dark" }, "en"),
    `${ORIGIN}/ru/~embed/trial?v=1&look=compact&theme=dark`,
  );
});

test("what the published site chose: the first visible section on a visible page", () => {
  const doc = {
    defaultLocale: "ar",
    locales: ["en", "ar"],
    pages: [
      { path: "/hidden", hidden: true, sections: [{ kind: "trials", items: [{ ref: "x" }] }] },
      {
        path: "/trial",
        sections: [
          { kind: "trials", hidden: true, items: [{ ref: "y" }] },
          { kind: "trials", items: [{ ref: "evt_1" }] },
        ],
      },
    ],
  };
  const found = sectionOf(doc, "trials");
  assert.equal(found?.path, "/trial");
  assert.deepEqual(found?.section.items, [{ ref: "evt_1" }]);
  assert.equal(sectionOf(doc, "branches"), null);
  assert.equal(sectionOf(null, "trials"), null);
  assert.deepEqual(siteLocales(doc), ["ar", "en"]);
});
