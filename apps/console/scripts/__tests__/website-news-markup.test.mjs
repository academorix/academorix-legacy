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
} from "../../src/components/website/news-markup.ts";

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

test("italic, lists and a quote survive the round trip", () => {
  const post = [
    "Small *groups* only, and **big** smiles.",
    "- Gi\n- Belt\n- Water bottle",
    "1. Warm up\n2. Drills\n3. Game",
    "> We keep groups small so every child gets the ball.",
  ].join("\n\n");
  const doc = newsMarkupToDoc(post);
  assert.deepEqual(
    doc.content.map((n) => n.type),
    ["paragraph", "bulletList", "orderedList", "blockquote"],
  );
  assert.deepEqual(doc.content[0].content[1], {
    type: "text",
    text: "groups",
    marks: [{ type: "italic" }],
  });
  assert.equal(doc.content[1].content.length, 3);
  assert.equal(newsDocToMarkup(doc), post);
});

test("what the markup can't hold keeps its words", () => {
  const doc = {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Small " },
          { type: "text", text: "groups", marks: [{ type: "underline" }] },
          { type: "text", text: " only" },
        ],
      },
      {
        type: "codeBlock",
        content: [{ type: "text", text: "Gi" }],
      },
      {
        type: "heading",
        attrs: { level: 1 },
        content: [{ type: "text", text: "Big", marks: [{ type: "bold" }] }],
      },
    ],
  };
  assert.equal(newsDocToMarkup(doc), "Small groups only\n\nGi\n\n## Big");
});

test("an italic run inside a word stays plain, as the markup's pattern wants spaces or punctuation", () => {
  const doc = {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          { type: "text", text: "un" },
          { type: "text", text: "believ", marks: [{ type: "italic" }] },
          { type: "text", text: "able, " },
          { type: "text", text: "really", marks: [{ type: "italic" }] },
          { type: "text", text: "." },
        ],
      },
    ],
  };
  assert.equal(newsDocToMarkup(doc), "unbelievable, *really*.");
});

test("list items and a quote with several runs keep their marks as one line each", () => {
  const doc = {
    type: "doc",
    content: [
      {
        type: "bulletList",
        content: [
          {
            type: "listItem",
            content: [
              {
                type: "paragraph",
                content: [
                  { type: "text", text: "Bring " },
                  { type: "text", text: "water", marks: [{ type: "bold" }] },
                ],
              },
            ],
          },
          { type: "listItem", content: [{ type: "paragraph" }] },
        ],
      },
      {
        type: "blockquote",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "First" }] },
          { type: "paragraph", content: [{ type: "text", text: "second" }] },
        ],
      },
    ],
  };
  assert.equal(newsDocToMarkup(doc), "- Bring **water**\n\n> First second");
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

test("the post field is the HeroUI Pro rich text editor with the board's tools", () => {
  const src = readFileSync(
    new URL("../../src/components/website/news-rich-text.tsx", import.meta.url),
    "utf8",
  );
  assert.match(src, /@heroui-pro\/react\/rich-text-editor/);
  for (const key of [
    "news.bold",
    "news.italic",
    "news.link",
    "news.bulletList",
    "news.numberedList",
    "news.quote",
    "news.picture",
    "news.undo",
    "news.styleMenu",
  ])
    assert.ok(src.includes(`console.website.${key}`), key);
  assert.match(src, /enableInputRules: false/);
});
