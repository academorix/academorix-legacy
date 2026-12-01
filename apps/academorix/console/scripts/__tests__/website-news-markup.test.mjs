#!/usr/bin/env node
/*
 * A news post's words between the platform rich text editor and the site's small markup (lead
 * decision A7, `src/components/website/news-markup.ts`): both ways are total, a post survives the
 * round trip, what the markup can't hold keeps its words, and posts stored before the editor moved
 * off TipTap (ACA-2643, CTO ruling on FIG-88) read and save byte for byte. Part of `pnpm test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { parseNewsBody, siteNewsProblems } from "@academorix/domain";

import { effectiveCapabilities } from "../../src/components/platform/rich-text/model.ts";
import {
  NEWS_MARKUP,
  newsDocToMarkup,
  newsMarkupToDoc,
} from "../../src/components/website/news-markup.ts";

const text = (t, marks = [], href) =>
  href ? { t: "text", text: t, marks, href } : { t: "text", text: t, marks };

const POST = [
  "Karate juniors grade at **Downtown Sports Park** from 10:00.",
  "## What to bring",
  "Bring the white gi. See [the timetable](/timetable) or [write to us](mailto:desk@elite.example).",
  "![Karate juniors bowing in](img_fake-abc12345)",
].join("\n\n");

/*
 * Stored bodies exactly as the server and the domain keep them today (their own tests:
 * `services/academorix/marketing/src/modules/site/__tests__/site-news.test.ts`, `packages/academorix/domain/src/core/site/__tests__/site-news.test.ts`).
 * These were written by the TipTap editor and must come back unchanged.
 */
const STORED = [
  "Camp day notes: the first paragraph.\n\n## Details\n\nMore words here.",
  "*Warm-up* starts at 16:00.\n\n- Bring water\n- Bring shin guards\n\n1. Arrive early\n2. Check in\n\n> We play for fun first.",
  "Our winter camp is back for four days.\n\n## What it costs\n\nAED 750.00 for the four days. **Lunch included.** [Book](/trial)\n\n![Afternoons are at the Marina pool.](img_fake-pool1234)",
  "مخيم الشتاء يعود لأربعة أيام.\n\n## ماذا نحضر\n\n- ماء\n- **حذاء رياضي**\n\n> نلعب للمتعة أولاً.\n\n[احجز](/trial)",
];

test("every stored post reads and saves byte for byte (nothing to migrate)", () => {
  for (const body of STORED) assert.equal(newsDocToMarkup(newsMarkupToDoc(body)), body);
  assert.equal(newsDocToMarkup(newsMarkupToDoc(POST)), POST);
});

test("the saved markup is what the site's renderer reads, block for block", () => {
  for (const body of STORED) {
    const saved = newsDocToMarkup(newsMarkupToDoc(body));
    assert.deepEqual(parseNewsBody(saved), parseNewsBody(body));
  }
});

test("the document has a paragraph, a heading, marks, links and the picture", () => {
  const doc = newsMarkupToDoc(POST);
  assert.deepEqual(
    doc.map((b) => b.t),
    ["p", "h2", "p", "figure"],
  );
  assert.deepEqual(doc[0].inline[1], text("Downtown Sports Park", ["bold"]));
  assert.deepEqual(doc[2].inline[1], text("the timetable", [], "/timetable"));
  assert.deepEqual(doc[3], {
    t: "figure",
    key: "img_fake-abc12345",
    caption: "Karate juniors bowing in",
  });
});

test("an empty post is an empty document, and back to nothing", () => {
  assert.deepEqual(newsMarkupToDoc(""), []);
  assert.deepEqual(newsMarkupToDoc(null), []);
  assert.equal(newsDocToMarkup(newsMarkupToDoc("")), "");
  assert.equal(newsDocToMarkup([{ t: "p", inline: [] }]), "");
});

test("italic, lists and a quote survive the round trip", () => {
  const post = [
    "Small *groups* only, and **big** smiles.",
    "- Gi\n- Belt\n- Water bottle",
    "1. Warm up\n2. Drills\n3. Game",
    "> We keep groups small so every child gets the ball.",
  ].join("\n\n");
  const doc = newsMarkupToDoc(post);
  assert.deepEqual(
    doc.map((b) => b.t),
    ["p", "ul", "ol", "quote"],
  );
  assert.deepEqual(doc[0].inline[1], text("groups", ["italic"]));
  assert.equal(doc[1].items.length, 3);
  assert.equal(newsDocToMarkup(doc), post);
});

test("what the markup can't hold keeps its words", () => {
  const doc = [
    { t: "p", inline: [text("Small "), text("groups", ["underline"]), text(" only")] },
    { t: "hr" },
    { t: "p", inline: [text("Gi", ["strike"])] },
    { t: "h3", inline: [text("Big", ["bold"])] },
    {
      t: "p",
      inline: [
        { t: "mention", id: "usr_1", name: "Sara" },
        text(" and "),
        { t: "token", name: "first_name" },
      ],
    },
  ];
  assert.equal(
    newsDocToMarkup(doc),
    "Small groups only\n\nGi\n\n## Big\n\n@Sara and {{first_name}}",
  );
});

test("an italic run inside a word stays plain, as the markup's pattern wants spaces or punctuation", () => {
  const doc = [
    {
      t: "p",
      inline: [
        text("un"),
        text("believ", ["italic"]),
        text("able, "),
        text("really", ["italic"]),
        text("."),
      ],
    },
  ];
  assert.equal(newsDocToMarkup(doc), "unbelievable, *really*.");
});

test("list items and quote lines with several runs keep their marks, one line each", () => {
  const doc = [
    { t: "ul", items: [[text("Bring "), text("water", ["bold"])], []] },
    { t: "quote", inline: [text("First")] },
    { t: "quote", inline: [text("second")] },
  ];
  assert.equal(newsDocToMarkup(doc), "- Bring **water**\n\n> First\n\n> second");
});

test("bold runs join, spaces stay outside the marks, and a link the site refuses is plain words", () => {
  const doc = [
    {
      t: "p",
      inline: [
        text("Join "),
        text("us ", ["bold"]),
        text("today", ["bold", "italic"]),
        text(" at "),
        text("this page", [], "javascript:alert(1)"),
        text(" or "),
        text("that one", [], "http://plain.example"),
      ],
    },
  ];
  assert.equal(newsDocToMarkup(doc), "Join **us today** at this page or that one");
});

test("a heading carries no marks or links, and a picture's caption no brackets", () => {
  const doc = [
    { t: "h2", inline: [text("Camp "), text("dates", ["bold"]), text(" here", [], "/camps")] },
    { t: "figure", key: "img_fake-abc12345", caption: "Gi [white]\nand belt" },
    { t: "figure", key: "", caption: "lost" },
  ];
  assert.equal(
    newsDocToMarkup(doc),
    "## Camp dates here\n\n![Gi  white  and belt](img_fake-abc12345)",
  );
});

test("the saved markup passes the server's checks", () => {
  const body = newsDocToMarkup(newsMarkupToDoc(STORED[2]));
  const problems = siteNewsProblems(
    {
      title: { en: "Winter camp" },
      topic: "camps",
      body: { en: body },
      cover: null,
      images: [{ key: "img_fake-pool1234", alt: { en: "Swimmers" }, people: "none" }],
      author: null,
      links: [],
    },
    { complete: true, defaultLocale: "en" },
  );
  assert.deepEqual(problems, []);
});

test("the post's format holds a quote and pictures, and the site's own links", () => {
  assert.equal(NEWS_MARKUP.quote, true);
  assert.equal(NEWS_MARKUP.pictures, true);
  for (const ok of [
    "/trial",
    "https://elite.example/camp",
    "mailto:desk@elite.example",
    "tel:+97140000000",
  ])
    assert.equal(NEWS_MARKUP.isHref(ok), true, ok);
  for (const bad of [
    "javascript:alert(1)",
    "http://plain.example",
    "//evil.example",
    "data:text/html,x",
  ])
    assert.equal(NEWS_MARKUP.isHref(bad), false, bad);
  const caps = effectiveCapabilities(
    { bold: true, italic: true, headings: true, subheadings: false, quote: true, pictures: true },
    NEWS_MARKUP,
  );
  assert.equal(caps.quote, true);
  assert.equal(caps.pictures, true);
  assert.equal(caps.subheadings, false);
  assert.equal(caps.underline, false);
});

test("the post field is the platform rich text editor with the post's tools, no TipTap", () => {
  const src = readFileSync(
    new URL("../../src/components/website/news-rich-text.tsx", import.meta.url),
    "utf8",
  );
  assert.match(src, /from "@\/components\/platform\/rich-text"/);
  assert.match(src, /format=\{NEWS_MARKUP\}/);
  assert.doesNotMatch(src, /@tiptap\/|prosemirror|@heroui-pro\/react\/rich-text-editor/);
  for (const tool of ["bold", "italic", "link", "headings", "lists", "quote", "pictures", "undo"])
    assert.match(src, new RegExp(`\\b${tool}: true`), tool);
  assert.match(src, /subheadings: false/, "the post holds one heading level");
  assert.match(src, /tokens: false/);
  assert.match(src, /mentions: false/);
  assert.match(src, /SITE_NEWS_LIMITS\.body/, "the post's length limit");
  assert.match(src, /SITE_NEWS_LIMITS\.images/, "the picture limit");
  assert.match(src, /dir=\{dirOf\(lang\)\}/, "Arabic and Urdu posts are written right to left");
  for (const key of [
    "news.field.post",
    "news.linkInvalid",
    "news.pictureAdd",
    "news.pictureRemove",
  ])
    assert.ok(src.includes(`console.website.${key}`), key);
});
