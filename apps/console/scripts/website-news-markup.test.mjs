#!/usr/bin/env node
/*
 * A news post's words between the rich text editor and the site's small markup (lead decision
 * A7, `src/components/website/news-markup.ts`): both ways are total, a post survives the round
 * trip, and what the markup can't hold keeps its words. Part of `pnpm test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  NEWS_PICTURE_NODE,
  newsDocToMarkup,
  newsMarkupToDoc,
} from "../src/components/website/news-markup.ts";

const POST = [
  "Karate juniors grade at **Downtown Sports Park** from 10:00.",
  "## What to bring",
  "Bring the white gi. See [the timetable](/timetable) or [write to us](mailto:desk@elite.example).",
  "![Karate juniors bowing in](img_abcdefgh1234)",
].join("\n\n");

test("a post survives the round trip through the editor's document", () => {
  assert.equal(newsDocToMarkup(newsMarkupToDoc(POST)), POST);
});

test("the document has a paragraph, a heading, marks and the picture node", () => {
  const doc = newsMarkupToDoc(POST);
  assert.equal(doc.type, "doc");
  const types = doc.content.map((n) => n.type);
  assert.deepEqual(types, ["paragraph", "heading", "paragraph", NEWS_PICTURE_NODE]);
  assert.deepEqual(doc.content[0].content[1], {
    type: "text",
    text: "Downtown Sports Park",
    marks: [{ type: "bold" }],
  });
  assert.deepEqual(doc.content[3].attrs, {
    key: "img_abcdefgh1234",
    caption: "Karate juniors bowing in",
  });
});

test("an empty post is one empty paragraph, and back to nothing", () => {
  assert.deepEqual(newsMarkupToDoc(""), { type: "doc", content: [{ type: "paragraph" }] });
  assert.equal(newsDocToMarkup(newsMarkupToDoc("")), "");
});

test("what the markup can't hold keeps its words", () => {
  const doc = {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Small " },
          { type: "text", text: "groups", marks: [{ type: "italic" }] },
          { type: "text", text: " only" },
        ],
      },
      {
        type: "bulletList",
        content: [
          {
            type: "listItem",
            content: [{ type: "paragraph", content: [{ type: "text", text: "Gi" }] }],
          },
          {
            type: "listItem",
            content: [{ type: "paragraph", content: [{ type: "text", text: "Belt" }] }],
          },
        ],
      },
      {
        type: "heading",
        attrs: { level: 1 },
        content: [{ type: "text", text: "Big", marks: [{ type: "bold" }] }],
      },
    ],
  };
  assert.equal(newsDocToMarkup(doc), "Small groups only\n\nGi\n\nBelt\n\n## Big");
});

test("bold runs join, spaces stay outside the marks, and a link the site refuses is plain words", () => {
  const doc = {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Join " },
          { type: "text", text: "us ", marks: [{ type: "bold" }] },
          { type: "text", text: "today", marks: [{ type: "bold" }, { type: "italic" }] },
          { type: "text", text: " at ", marks: [] },
          {
            type: "text",
            text: "this page",
            marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }],
          },
        ],
      },
    ],
  };
  assert.equal(newsDocToMarkup(doc), "Join **us today** at this page");
});

test("the post field is the HeroUI Pro rich text editor with the board's four tools", () => {
  const src = readFileSync(
    new URL("../src/components/website/news-rich-text.tsx", import.meta.url),
    "utf8",
  );
  assert.match(src, /@heroui-pro\/react\/rich-text-editor/);
  for (const key of ["news.bold", "news.heading", "news.link", "news.picture"])
    assert.ok(src.includes(`console.website.${key}`), key);
  assert.match(src, /enableInputRules: false/);
});
