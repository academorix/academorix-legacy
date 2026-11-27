import { isNewsHref, parseNewsBody, type SiteNewsInline } from "@academorix/domain";

/*
 * A news post's words between the rich text editor and the site's small markup (`site-news.ts`,
 * lead decision A7): the editor (HeroUI Pro RichTextEditor, tiptap) edits a document, the draft
 * keeps the markup the site draws: paragraphs split by a blank line, `## ` a heading, `**bold**`,
 * `*italic*`, `[words](link)`, lines starting `- ` (a bulleted list), `1. ` (a numbered list) or
 * `> ` (a quote), and a picture on its own line as `![caption](img_…)`. Both ways are pure and
 * total: anything the markup can't hold (underline, a code block, a second heading level) is kept
 * as its plain words.
 */

/** The tiptap JSON shape this file reads and writes (a subset of `JSONContent`). */
export interface NewsDocNode {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: NewsDocNode[];
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  text?: string;
}

/** The node name of a picture inside a post. */
export const NEWS_PICTURE_NODE = "newsPicture";

const textNode = (part: SiteNewsInline): NewsDocNode =>
  part.t === "bold"
    ? { type: "text", text: part.text, marks: [{ type: "bold" }] }
    : part.t === "italic"
      ? { type: "text", text: part.text, marks: [{ type: "italic" }] }
      : part.t === "link"
        ? { type: "text", text: part.text, marks: [{ type: "link", attrs: { href: part.href } }] }
        : { type: "text", text: part.text };

const paragraphOf = (parts: readonly SiteNewsInline[]): NewsDocNode => {
  const nodes = parts.filter((p) => p.text.length > 0).map(textNode);
  return nodes.length ? { type: "paragraph", content: nodes } : { type: "paragraph" };
};

/** The markup as an editor document (an empty post is one empty paragraph). */
export function newsMarkupToDoc(markup: string | null | undefined): NewsDocNode {
  const content: NewsDocNode[] = parseNewsBody(markup).map((b): NewsDocNode => {
    switch (b.t) {
      case "h":
        return { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: b.text }] };
      case "img":
        return { type: NEWS_PICTURE_NODE, attrs: { key: b.key, caption: b.caption } };
      case "ul":
      case "ol":
        return {
          type: b.t === "ul" ? "bulletList" : "orderedList",
          content: b.items.map((item) => ({ type: "listItem", content: [paragraphOf(item)] })),
        };
      case "quote":
        return { type: "blockquote", content: [paragraphOf(b.parts)] };
      case "p":
        return paragraphOf(b.parts);
    }
  });
  return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
}

type Run =
  | { kind: "text" }
  | { kind: "bold" }
  | { kind: "italic" }
  | { kind: "link"; href: string };

const runOf = (n: NewsDocNode): Run => {
  const link = n.marks?.find((m) => m.type === "link");
  const href = typeof link?.attrs?.href === "string" ? link.attrs.href.trim() : "";
  if (link && isNewsHref(href)) return { kind: "link", href };
  // Bold wins over italic: the markup holds one mark on a run.
  if (n.marks?.some((m) => m.type === "bold")) return { kind: "bold" };
  if (n.marks?.some((m) => m.type === "italic")) return { kind: "italic" };
  return { kind: "text" };
};

const sameRun = (a: Run, b: Run) =>
  a.kind === b.kind && (a.kind !== "link" || (b.kind === "link" && a.href === b.href));

/** One line's words: runs of the same kind joined, then written as the markup writes them. */
function inline(nodes: readonly NewsDocNode[] | undefined): string {
  const runs: { run: Run; text: string }[] = [];
  for (const n of nodes ?? []) {
    const text = n.type === "text" ? (n.text ?? "") : n.type === "hardBreak" ? " " : "";
    if (!text) continue;
    const run = n.type === "text" ? runOf(n) : ({ kind: "text" } as Run);
    const last = runs.at(-1);
    if (last && sameRun(last.run, run)) last.text += text;
    else runs.push({ run, text });
  }
  let out = "";
  runs.forEach(({ run, text }, i) => {
    const words = text.replace(/\s*\n\s*/g, " ");
    if (run.kind === "text" || !words.trim()) {
      out += words;
      return;
    }
    // Spaces stay outside the marks, as the markup's pattern wants them.
    const lead = words.match(/^\s*/)![0];
    const tail = words.match(/\s*$/)![0];
    const core = words.trim();
    if (run.kind === "bold") out += `${lead}**${core.replace(/\*/g, "")}**${tail}`;
    else if (run.kind === "italic") {
      // `*` next to a letter or digit is not an italic mark in the markup: those words stay plain.
      const before = (out + lead).slice(-1);
      const after = (tail + (runs[i + 1]?.text ?? "")).slice(0, 1);
      const word = (c: string) => /[\p{L}\p{N}_]/u.test(c);
      const plain = core.replace(/\*/g, "");
      out += word(before) || word(after) ? `${lead}${plain}${tail}` : `${lead}*${plain}*${tail}`;
    } else out += `${lead}[${core.replace(/[[\]]/g, "")}](${run.href})${tail}`;
  });
  return out.trim();
}

/** Every paragraph-like block inside a node, flattened (a list item, a quote, a code block). */
function blocks(node: NewsDocNode): string[] {
  switch (node.type) {
    case "paragraph":
      return [inline(node.content)];
    case "heading": {
      const text = inline(node.content)
        .replace(/\*+|\[|\]\([^)]*\)/g, "")
        .replace(/\s+/g, " ")
        .trim();
      return text ? [`## ${text}`] : [];
    }
    case NEWS_PICTURE_NODE: {
      const key = typeof node.attrs?.key === "string" ? node.attrs.key : "";
      const caption = typeof node.attrs?.caption === "string" ? node.attrs.caption : "";
      return key ? [`![${caption.replace(/[[\]\n]/g, " ").trim()}](${key})`] : [];
    }
    case "bulletList":
    case "orderedList": {
      const items = (node.content ?? [])
        .map((li) => (li.content ?? []).flatMap(blocks).join(" ").replace(/\s+/g, " ").trim())
        .filter(Boolean);
      return items.length
        ? [
            items
              .map((x, i) => (node.type === "bulletList" ? `- ${x}` : `${i + 1}. ${x}`))
              .join("\n"),
          ]
        : [];
    }
    case "blockquote": {
      const text = (node.content ?? []).flatMap(blocks).join(" ").replace(/\s+/g, " ").trim();
      return text ? [`> ${text}`] : [];
    }
    case "codeBlock":
      return [(node.content ?? []).map((n) => n.text ?? "").join(" ")];
    default:
      return (node.content ?? []).flatMap(blocks);
  }
}

/** The editor document as the post's markup. */
export function newsDocToMarkup(doc: NewsDocNode | null | undefined): string {
  return (doc?.content ?? [])
    .flatMap(blocks)
    .map((b) => b.trim())
    .filter(Boolean)
    .join("\n\n");
}
