import { isNewsHref, parseNewsBody, type SiteNewsInline } from "@academorix/domain";

/*
 * A news post's words between the rich text editor and the site's small markup (`site-news.ts`,
 * lead decision A7): the editor (HeroUI Pro RichTextEditor, tiptap) edits a document, the draft
 * keeps the markup the site draws: paragraphs split by a blank line, `## ` a heading, `**bold**`,
 * `[words](link)`, and a picture on its own line as `![caption](img_…)`. Both ways are pure and
 * total: anything the markup can't hold (italic, a list, a quote) is kept as its plain words.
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
    : part.t === "link"
      ? { type: "text", text: part.text, marks: [{ type: "link", attrs: { href: part.href } }] }
      : { type: "text", text: part.text };

/** The markup as an editor document (an empty post is one empty paragraph). */
export function newsMarkupToDoc(markup: string | null | undefined): NewsDocNode {
  const content: NewsDocNode[] = parseNewsBody(markup).map((b) => {
    if (b.t === "h")
      return { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: b.text }] };
    if (b.t === "img")
      return { type: NEWS_PICTURE_NODE, attrs: { key: b.key, caption: b.caption } };
    const parts = b.parts.filter((p) => p.text.length > 0).map(textNode);
    return parts.length ? { type: "paragraph", content: parts } : { type: "paragraph" };
  });
  return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
}

type Run = { kind: "text" } | { kind: "bold" } | { kind: "link"; href: string };

const runOf = (n: NewsDocNode): Run => {
  const link = n.marks?.find((m) => m.type === "link");
  const href = typeof link?.attrs?.href === "string" ? link.attrs.href.trim() : "";
  if (link && isNewsHref(href)) return { kind: "link", href };
  if (n.marks?.some((m) => m.type === "bold")) return { kind: "bold" };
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
  return runs
    .map(({ run, text }) => {
      const words = text.replace(/\s*\n\s*/g, " ");
      if (run.kind === "text" || !words.trim()) return words;
      // Spaces stay outside the marks, as the markup's pattern wants them.
      const lead = words.match(/^\s*/)![0];
      const tail = words.match(/\s*$/)![0];
      const core = words.trim();
      if (run.kind === "bold") return `${lead}**${core.replace(/\*/g, "")}**${tail}`;
      return `${lead}[${core.replace(/[[\]]/g, "")}](${run.href})${tail}`;
    })
    .join("")
    .trim();
}

/** Every paragraph-like block inside a node, flattened (a list item, a quote, a code block). */
function blocks(node: NewsDocNode): string[] {
  switch (node.type) {
    case "paragraph":
      return [inline(node.content)];
    case "heading": {
      const text = inline(node.content)
        .replace(/\*\*|\[|\]\([^)]*\)/g, "")
        .replace(/\s+/g, " ")
        .trim();
      return text ? [`## ${text}`] : [];
    }
    case NEWS_PICTURE_NODE: {
      const key = typeof node.attrs?.key === "string" ? node.attrs.key : "";
      const caption = typeof node.attrs?.caption === "string" ? node.attrs.caption : "";
      return key ? [`![${caption.replace(/[[\]\n]/g, " ").trim()}](${key})`] : [];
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
