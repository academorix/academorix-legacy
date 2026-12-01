import assert from "node:assert/strict";
import { test } from "node:test";
import {
  activeTrigger,
  counterState,
  effectiveCapabilities,
  filterItems,
  hrefCheck,
  isEmptyDoc,
  isSafeHref,
  mentionIds,
  moveIndex,
  parseMarkdown,
  parseText,
  serialiseDoc,
  serialiseHtml,
  serialiseMarkdown,
  serialiseText,
  smsSegments,
  unknownTokens,
  visibleText,
  type Doc,
  type RichTextAdapter,
  type RichTextFormat,
  type RichTextToken,
} from "../model.ts";

const tokens: RichTextToken[] = [
  { name: "first_name", label: "First name", sample: "Sara" },
  { name: "academy_name", label: "Academy name", sample: "Al Nasr Academy" },
];

test("plain text round-trips byte for byte, fields become chips and write back as {{name}}", () => {
  const src = "Hi {{first_name}},\n\nPractice at {{academy_name}} moves.\n";
  const doc = parseText(src, tokens);
  assert.equal(doc.length, 4);
  assert.deepEqual(doc[0], {
    t: "p",
    inline: [
      { t: "text", text: "Hi ", marks: [] },
      { t: "token", name: "first_name" },
      { t: "text", text: ",", marks: [] },
    ],
  });
  assert.equal(serialiseText(doc), src);
  assert.equal(serialiseDoc(doc, "text"), src);
});

test("spaces inside the braces are tolerated on load and written back tight", () => {
  const doc = parseText("Hello {{ first_name }}", tokens);
  assert.equal(serialiseText(doc), "Hello {{first_name}}");
});

test("a name the server does not accept stays text and is reported", () => {
  const src = "Hi {{nickname}} and {{first_name}}";
  const doc = parseText(src, tokens);
  assert.equal(serialiseText(doc), src);
  assert.deepEqual(unknownTokens(src, tokens), ["nickname"]);
  assert.deepEqual(unknownTokens("Hi {{first_name}}", tokens), []);
});

test("empty input is an empty document and an empty string", () => {
  assert.deepEqual(parseText("", tokens), []);
  assert.equal(serialiseDoc([], "html"), "");
  assert.equal(serialiseDoc([], "markdown"), "");
  assert.equal(serialiseDoc([], "text"), "");
});

test("capabilities are cut to what the stored format carries", () => {
  const text = effectiveCapabilities("email", "text");
  assert.equal(text.bold, false);
  assert.equal(text.lists, false);
  assert.equal(text.tokens, true);
  assert.equal(effectiveCapabilities("email", "markdown").underline, false);
  assert.equal(effectiveCapabilities("email", "html").underline, true);
  assert.equal(effectiveCapabilities("sms", "html").mentions, false);
  assert.equal(effectiveCapabilities({ bold: true }, "html").bold, true);
});

const rich: Doc = [
  { t: "h2", inline: [{ t: "text", text: "Camp news", marks: [] }] },
  {
    t: "p",
    inline: [
      { t: "text", text: "Dear ", marks: [] },
      { t: "token", name: "first_name" },
      { t: "text", text: ", ", marks: [] },
      { t: "text", text: "bring water", marks: ["bold", "italic"] },
      { t: "text", text: " ", marks: [] },
      { t: "text", text: "details", marks: [], href: "https://example.com/a?b=1" },
      { t: "text", text: " ", marks: [] },
      { t: "mention", id: "u_1", name: "Coach Omar" },
    ],
  },
  {
    t: "ul",
    items: [[{ t: "text", text: "boots", marks: [] }], [{ t: "text", text: "kit", marks: [] }]],
  },
  { t: "ol", items: [[{ t: "text", text: "arrive", marks: [] }]] },
  { t: "hr" },
];

test("markdown round-trips marks, links, lists, rule and mention", () => {
  const md = serialiseMarkdown(rich);
  assert.equal(
    md,
    [
      "## Camp news",
      "Dear {{first_name}}, ***bring water*** [details](https://example.com/a?b=1) [@Coach Omar](mention:u_1)",
      "- boots\n- kit",
      "1. arrive",
      "---",
    ].join("\n\n"),
  );
  assert.deepEqual(parseMarkdown(md, tokens), rich);
});

test("markdown escapes what would read as syntax, and a lead that looks like a list", () => {
  const doc: Doc = [
    { t: "p", inline: [{ t: "text", text: "2*3 = 6 [x]", marks: [] }] },
    { t: "p", inline: [{ t: "text", text: "- not a list", marks: [] }] },
    { t: "p", inline: [{ t: "text", text: "1. not either", marks: [] }] },
    { t: "p", inline: [{ t: "text", text: "---", marks: [] }] },
  ];
  assert.deepEqual(parseMarkdown(serialiseMarkdown(doc), tokens), doc);
});

test("html writes tags, escapes text, keeps only safe links", () => {
  const html = serialiseHtml(rich);
  assert.equal(
    html,
    '<h2>Camp news</h2><p>Dear {{first_name}}, <strong><em>bring water</em></strong> <a href="https://example.com/a?b=1">details</a> <span data-mention="u_1">@Coach Omar</span></p><ul><li>boots</li><li>kit</li></ul><ol><li>arrive</li></ol><hr>',
  );
  const unsafe: Doc = [
    {
      t: "p",
      inline: [{ t: "text", text: "<b>&", marks: ["underline"], href: "javascript:alert(1)" }],
    },
  ];
  assert.equal(serialiseHtml(unsafe), "<p><u>&lt;b&gt;&amp;</u></p>");
});

test("mention ids are listed once each", () => {
  const doc: Doc = [
    {
      t: "p",
      inline: [
        { t: "mention", id: "a", name: "A" },
        { t: "mention", id: "a", name: "A" },
        { t: "mention", id: "b", name: "B" },
      ],
    },
  ];
  assert.deepEqual(mentionIds(doc), ["a", "b"]);
  assert.equal(serialiseText(doc), "@A@A@B");
});

test("SMS segments: GSM 160/153, Arabic and Russian 70/67, extended characters count twice", () => {
  assert.deepEqual(smsSegments(""), { encoding: "gsm", units: 0, segments: 0, perSegment: 160 });
  assert.equal(smsSegments("a".repeat(160)).segments, 1);
  assert.equal(smsSegments("a".repeat(161)).segments, 2);
  assert.equal(smsSegments("a".repeat(306)).segments, 2);
  assert.equal(smsSegments("a".repeat(307)).segments, 3);
  assert.equal(smsSegments("{").units, 2);
  const ar = smsSegments("مرحبا ".repeat(12));
  assert.equal(ar.encoding, "ucs2");
  assert.equal(ar.segments, 2);
  assert.equal(smsSegments("Привет".repeat(11)).segments, 1);
  assert.equal(smsSegments("Привет".repeat(12)).segments, 2);
});

test("the counter counts what a reader sees: fields are their samples", () => {
  const doc = parseText("Hi {{first_name}}", tokens);
  assert.equal(visibleText(doc, tokens), "Hi Sara");
  const c = counterState(visibleText(doc, tokens), { kind: "characters", max: 6 });
  assert.deepEqual(c, { kind: "characters", count: 7, max: 6, over: true });
  assert.equal(counterState("x", undefined), null);
  const s = counterState("a".repeat(500), { kind: "sms", maxSegments: 3 });
  assert.equal(s?.over, true);
  assert.equal(s?.sms?.segments, 4);
});

test("a trigger starts the line or follows a space; an address does not open a menu", () => {
  assert.deepEqual(activeTrigger("/"), { char: "/", query: "", length: 1 });
  assert.deepEqual(activeTrigger("Hello /fi"), { char: "/", query: "fi", length: 3 });
  assert.equal(activeTrigger("http://x"), null);
  assert.equal(activeTrigger("a@b"), null);
  assert.deepEqual(activeTrigger("Ask @"), { char: "@", query: "", length: 1 });
  assert.deepEqual(activeTrigger("Ask @Sara Al"), { char: "@", query: "Sara Al", length: 8 });
  assert.equal(activeTrigger("Ask @Sara Al Q"), null);
  assert.deepEqual(activeTrigger("اسأل @سا"), { char: "@", query: "سا", length: 3 });
});

test("filter ranks prefix first and ignores accents and case", () => {
  const items = [
    { label: "Omar Sara" },
    { label: "Sára Khan" },
    { label: "Maria", keywords: ["sarah"] },
  ];
  assert.deepEqual(
    filterItems(items, "sar").map((i) => i.label),
    ["Sára Khan", "Omar Sara", "Maria"],
  );
  assert.equal(filterItems(items, "zzz").length, 0);
  assert.equal(filterItems(items, "").length, 3);
});

test("menu movement wraps", () => {
  assert.equal(moveIndex(0, -1, 3), 2);
  assert.equal(moveIndex(2, 1, 3), 0);
  assert.equal(moveIndex(0, 1, 0), 0);
});

// ── adapters, quotes and pictures (ACA-2643: the one editor holds the website's news posts) ──

const words: RichTextAdapter = {
  parse: (src) => (src ? [{ t: "p", inline: [{ t: "text", text: src, marks: [] }] }] : []),
  serialise: (doc) => serialiseText(doc),
  quote: true,
  pictures: true,
  isHref: (href) => href.startsWith("/"),
};

test("an adapter decides the quote, pictures and links; the built-in formats never offer them", () => {
  const asked = { bold: true, headings: true, quote: true, pictures: true, undo: true };
  const own = effectiveCapabilities(asked, words);
  assert.equal(own.quote, true);
  assert.equal(own.pictures, true);
  assert.equal(own.undo, true);
  assert.equal(own.subheadings, false, "a second heading level only when asked");
  const builtIn: RichTextFormat[] = ["text", "markdown", "html"];
  for (const format of builtIn) {
    const built = effectiveCapabilities(asked, format);
    assert.equal(built.quote, false, String(format));
    assert.equal(built.pictures, false, String(format));
  }
  const plain = effectiveCapabilities(asked, { ...words, quote: false, pictures: false });
  assert.equal(plain.quote, false);
  assert.equal(plain.pictures, false);
  assert.equal(effectiveCapabilities("email", "html").subheadings, true);
  assert.equal(
    effectiveCapabilities({ headings: false, subheadings: true }, "html").subheadings,
    false,
  );
  assert.equal(hrefCheck(words)("/trial"), true);
  assert.equal(hrefCheck(words)("https://x.example"), false);
  assert.equal(hrefCheck("html"), isSafeHref);
});

test("a picture is content, a quote is words, and the built-in formats keep the quote's words", () => {
  const doc: Doc = [
    { t: "quote", inline: [{ t: "text", text: "We play for fun", marks: ["bold"] }] },
    { t: "figure", key: "img_fake-abc12345", caption: "Warm-up" },
    { t: "p", inline: [{ t: "mention", id: "usr_1", name: "Sara" }] },
  ];
  assert.equal(isEmptyDoc([{ t: "figure", key: "img_fake-abc12345", caption: "" }]), false);
  assert.equal(isEmptyDoc([{ t: "quote", inline: [] }]), true);
  assert.equal(serialiseText(doc), "We play for fun\n@Sara");
  assert.equal(serialiseMarkdown(doc), "**We play for fun**\n\n[@Sara](mention:usr_1)");
  assert.equal(
    serialiseHtml(doc),
    '<p><strong>We play for fun</strong></p><p><span data-mention="usr_1">@Sara</span></p>',
  );
  assert.deepEqual(mentionIds(doc), ["usr_1"]);
  assert.equal(serialiseDoc(doc, words), "We play for fun\n@Sara");
  assert.equal(serialiseDoc([], words), "");
});
