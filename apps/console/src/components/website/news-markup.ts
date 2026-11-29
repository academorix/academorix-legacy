import { isNewsHref, parseNewsBody, type SiteNewsInline } from "@academorix/domain";

import {
  normaliseInline,
  type Block,
  type Doc,
  type Inline,
  type Mark,
  type RichTextAdapter,
  type TextRun,
} from "../platform/rich-text/model";

/*
 * A news post's words between the platform rich text editor and the site's small markup
 * (`site-news.ts`, lead decision A7). The editor (`components/platform/rich-text`, the one rich
 * text editor, ui.md 5g.6) edits its document; the draft keeps the markup the site draws:
 * paragraphs split by a blank line, `## ` a heading, `**bold**`, `*italic*`, `[words](link)`,
 * lines starting `- ` (a bulleted list), `1. ` (a numbered list) or `> ` (a quote), and a picture on
 * its own line as `![caption](img_…)`. Both ways are pure and total: anything the markup can't
 * hold (underline, strike, a second heading level, a divider) is kept as its plain words. What is
 * stored never changed: posts written with the earlier editor read and save the same.
 */

const run = (text: string, marks: Mark[] = [], href?: string): TextRun =>
  href ? { t: "text", text, marks, href } : { t: "text", text, marks };

const inlineOf = (parts: readonly SiteNewsInline[]): Inline[] =>
  normaliseInline(
    parts
      .filter((p) => p.text.length > 0)
      .map((p) =>
        p.t === "bold"
          ? run(p.text, ["bold"])
          : p.t === "italic"
            ? run(p.text, ["italic"])
            : p.t === "link"
              ? run(p.text, [], p.href)
              : run(p.text),
      ),
  );

/** The markup as the editor's document (an empty post is an empty document). */
export function newsMarkupToDoc(markup: string | null | undefined): Doc {
  return parseNewsBody(markup).map((b): Block => {
    switch (b.t) {
      case "h":
        return { t: "h2", inline: b.text ? [run(b.text)] : [] };
      case "img":
        return { t: "figure", key: b.key, caption: b.caption };
      case "ul":
      case "ol":
        return { t: b.t, items: b.items.map(inlineOf) };
      case "quote":
        return { t: "quote", inline: inlineOf(b.parts) };
      case "p":
        return { t: "p", inline: inlineOf(b.parts) };
    }
  });
}

type Run =
  | { kind: "text" }
  | { kind: "bold" }
  | { kind: "italic" }
  | { kind: "link"; href: string };

const runOf = (n: Inline): Run => {
  if (n.t !== "text") return { kind: "text" };
  const href = n.href?.trim() ?? "";
  if (href && isNewsHref(href)) return { kind: "link", href };
  // Bold wins over italic: the markup holds one mark on a run.
  if (n.marks.includes("bold")) return { kind: "bold" };
  if (n.marks.includes("italic")) return { kind: "italic" };
  return { kind: "text" };
};

const sameRun = (a: Run, b: Run) =>
  a.kind === b.kind && (a.kind !== "link" || (b.kind === "link" && a.href === b.href));

/** The words of one inline piece (a field or a mention, which a post never offers, as words). */
const wordsOf = (n: Inline): string =>
  n.t === "text" ? n.text : n.t === "token" ? `{{${n.name}}}` : `@${n.name}`;

const edge = (words: string, at: "start" | "end") =>
  (at === "start" ? /^\s*/ : /\s*$/).exec(words)?.[0] ?? "";

/** One line's words: runs of the same kind joined, then written as the markup writes them. */
function inline(nodes: readonly Inline[]): string {
  const runs: { run: Run; text: string }[] = [];
  for (const n of nodes) {
    const text = wordsOf(n);
    if (!text) continue;
    const kind = runOf(n);
    const last = runs.at(-1);
    if (last && sameRun(last.run, kind)) last.text += text;
    else runs.push({ run: kind, text });
  }
  let out = "";
  runs.forEach(({ run: kind, text }, i) => {
    const words = text.replace(/\s*\n\s*/g, " ");
    if (kind.kind === "text" || !words.trim()) {
      out += words;
      return;
    }
    // Spaces stay outside the marks, as the markup's pattern wants them.
    const lead = edge(words, "start");
    const tail = edge(words, "end");
    const core = words.trim();
    if (kind.kind === "bold") out += `${lead}**${core.replace(/\*/g, "")}**${tail}`;
    else if (kind.kind === "italic") {
      // `*` next to a letter or digit is not an italic mark in the markup: those words stay plain.
      const before = (out + lead).slice(-1);
      const after = (tail + (runs[i + 1]?.text ?? "")).slice(0, 1);
      const word = (c: string) => /[\p{L}\p{N}_]/u.test(c);
      const plain = core.replace(/\*/g, "");
      out += word(before) || word(after) ? `${lead}${plain}${tail}` : `${lead}*${plain}*${tail}`;
    } else out += `${lead}[${core.replace(/[[\]]/g, "")}](${kind.href})${tail}`;
  });
  return out.trim();
}

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/** One block of the document as the markup's block (none when it holds no words). */
function blockOf(b: Block): string | null {
  switch (b.t) {
    case "p":
      return inline(b.inline);
    case "h2":
    case "h3": {
      // The post holds one heading level, and a heading carries no marks or links.
      const text = oneLine(inline(b.inline).replace(/\*+|\[|\]\([^)]*\)/g, ""));
      return text ? `## ${text}` : null;
    }
    case "quote": {
      const text = oneLine(inline(b.inline));
      return text ? `> ${text}` : null;
    }
    case "figure":
      return b.key ? `![${b.caption.replace(/[[\]\n]/g, " ").trim()}](${b.key})` : null;
    case "ul":
    case "ol": {
      const items = b.items.map((item) => oneLine(inline(item))).filter(Boolean);
      return items.length
        ? items.map((x, i) => (b.t === "ul" ? `- ${x}` : `${i + 1}. ${x}`)).join("\n")
        : null;
    }
    case "hr":
      return null;
  }
}

/** The editor's document as the post's markup. */
export function newsDocToMarkup(doc: Doc | null | undefined): string {
  return (doc ?? [])
    .map(blockOf)
    .map((b) => b?.trim() ?? "")
    .filter(Boolean)
    .join("\n\n");
}

/**
 * The post's markup as the editor's stored format: a quote and pictures, and links to a page of
 * the site or an https, mailto or tel address (`isNewsHref`, the server's own rule).
 */
export const NEWS_MARKUP: RichTextAdapter = {
  parse: newsMarkupToDoc,
  serialise: newsDocToMarkup,
  quote: true,
  pictures: true,
  isHref: (href) => isNewsHref(href.trim()),
};
