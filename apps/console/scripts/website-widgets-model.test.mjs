#!/usr/bin/env node
/*
 * Website widgets in the console (study 03-embed-widgets §12): the pure model behind the set-up
 * drawer (`src/components/website/widgets/widgets-model.ts`). Part of `pnpm test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  codeText,
  daysUntil,
  draftFrom,
  draftKey,
  keyNameFrom,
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
  PINNED_LOADER,
  WIDGET_IDS,
  widgetPagePath,
} from "../src/components/website/widgets/widgets-model.ts";

const ORIGIN = "https://elitesports.sites.academorix.com";

test("the eight widgets of the board, every one ready from day 1 (owner, 15 Nov)", () => {
  assert.equal(WIDGET_IDS.length, 8);
  assert.deepEqual(
    WIDGET_IDS.filter((id) => isReadyWidget(id)),
    ["trial", "timetable", "open-day", "branches", "programmes", "register", "enquiry", "results"],
  );
  assert.equal(isReadyWidget("nope"), false);
});

test("a stored draft is read field by field; anything unknown falls back", () => {
  assert.deepEqual(draftFrom(null), DEFAULT_DRAFT);
  assert.deepEqual(
    draftFrom({ widget: "nope", look: "compact", mode: "popup", theme: "dark", lang: "fr" }),
    { ...DEFAULT_DRAFT, look: "compact", theme: "dark" },
  );
});

test("six steps, with done, current and upcoming", () => {
  assert.equal(STEPS.length, 6);
  assert.equal(stepIndex("code"), 4);
  assert.equal(stepIndex("nope"), 0);
  assert.deepEqual(stepStates(2), ["done", "done", "current", "upcoming", "upcoming", "upcoming"]);
});

test("the code: loader on the site address with the key, the element, the fallback link escaped", () => {
  const input = {
    origin: ORIGIN,
    draft: { widget: "trial", look: "card", mode: "inline", theme: "auto", lang: "auto" },
    fallbackHref: fallbackUrl(ORIGIN, "/trial", "auto", "en"),
    fallbackText: 'Book a free trial at "Elite" <Sports> & Co',
  };
  const KEY = "pk_live_ae1_7Gq2Hc9LmR4tVx8Nd3Wp6Kb1Ys5Fj0Ta";
  const code = codeText(snippetParts({ ...input, key: KEY }));
  // The board's layout (EmbedSnippet step 5).
  assert.equal(
    code,
    `<script async\n  src="${ORIGIN}/embed/v1/loader.js"\n  data-key="${KEY}"></script>\n` +
      `<academorix-trial theme="auto" lang="auto">\n` +
      `  <a href="${ORIGIN}/trial">\n` +
      `    Book a free trial at &quot;Elite&quot; &lt;Sports&gt; &amp; Co</a>\n` +
      `</academorix-trial>`,
  );
  // Without a key yet: no data-key (the visitor keeps the link on any site).
  assert.doesNotMatch(codeText(snippetParts(input)), /data-key/);
});

test("a pinned loader: its own path, its integrity hash and crossorigin", () => {
  const code = codeText(
    snippetParts({
      origin: ORIGIN,
      draft: { ...DEFAULT_DRAFT, version: "pinned" },
      fallbackHref: `${ORIGIN}/trial`,
      fallbackText: "Book",
    }),
  );
  assert.match(code, new RegExp(`src="${ORIGIN}/embed/v${PINNED_LOADER.version}/loader.js"`));
  assert.match(
    code,
    /\n {2}integrity="sha384-[A-Za-z0-9+/=]+"\n {2}crossorigin="anonymous"><\/script>/,
  );
  assert.equal(draftFrom({ version: "pinned" }).version, "pinned");
  assert.equal(draftFrom({ version: "2.0" }).version, "latest");
});

test("the pinned loader is the one the sites build pins (public/embed/versions.json)", () => {
  const file = new URL("../../sites/public/embed/versions.json", import.meta.url);
  const pins = JSON.parse(readFileSync(file, "utf8"));
  assert.equal(PINNED_LOADER.version, pins.latest);
  assert.equal(PINNED_LOADER.integrity, pins.versions[pins.latest]);
});

test("the key the code carries: the draft's own, else the first live key", () => {
  const keys = [
    { id: "wk_testtesttest", kind: "test", key: "t", status: "test" },
    { id: "wk_livelivelive", kind: "live", key: "l", status: "working" },
  ];
  assert.equal(draftKey(keys, "wk_testtesttest")?.id, "wk_testtesttest");
  assert.equal(draftKey(keys, null)?.id, "wk_livelivelive");
  assert.equal(draftKey(keys, "wk_gonegonegone")?.id, "wk_livelivelive");
  assert.equal(draftKey([], null), null);
  assert.equal(draftFrom({ keyId: "wk_livelivelive" }).keyId, "wk_livelivelive");
  assert.equal(draftFrom({ keyId: "nope" }).keyId, null);
  assert.equal(daysUntil(new Date(Date.now() + 3.2 * 86_400_000).toISOString()), 4);
  assert.equal(daysUntil(new Date(Date.now() - 1000).toISOString()), 0);
  assert.equal(keyNameFrom("https://www.elitesports.example"), "www.elitesports.example");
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

test("a widget's fallback page: the form's own page, else its section's page", () => {
  const doc = {
    defaultLocale: "en",
    locales: ["en"],
    pages: [
      { path: "/", sections: [{ kind: "programmes", items: [] }] },
      { path: "/contact", sections: [{ kind: "contact" }] },
      { path: "/old", hidden: true, sections: [{ kind: "results", items: [] }] },
    ],
  };
  assert.equal(widgetPagePath(doc, "programmes"), "/");
  assert.equal(widgetPagePath(doc, "enquiry"), "/contact");
  // The registration page is built in, listed or not.
  assert.equal(widgetPagePath(doc, "register"), "/register");
  assert.equal(widgetPagePath(doc, "results"), null);
  assert.equal(widgetPagePath(null, "register"), null);
});
