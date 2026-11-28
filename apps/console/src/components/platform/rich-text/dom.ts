import {
  isSafeHref,
  isTextBlock,
  normaliseInline,
  splitTokens,
  type Block,
  type Doc,
  type FigureBlock,
  type Inline,
  type Mark,
  type RichTextToken,
} from "./model";

/*
 * The browser half of the editor: draw a document into the editable element, read it back, and
 * parse stored HTML. Chips are `contenteditable="false"` spans and a picture is a
 * `contenteditable="false"` figure (the editor draws the caller's view inside it); everything else
 * is plain tags, so the DOM the browser edits is the DOM `readDoc` understands. `isHref` is the
 * stored format's link rule (default https, http, mailto and tel).
 */

type HrefCheck = (href: string) => boolean;

const ZWSP = /\u200B/g;
const CHIP =
  "mx-0.5 inline-flex max-w-full select-none items-center rounded-full border border-accent/40 bg-accent-soft px-2 align-baseline type-small text-accent-soft-foreground";

export interface ChipText {
  token: (name: string) => { label: string; aria: string };
  mention: (name: string) => { label: string; aria: string };
}

export function tokenChip(doc: Document, name: string, text: ChipText): HTMLElement {
  const { label, aria } = text.token(name);
  const el = doc.createElement("span");
  el.contentEditable = "false";
  el.dataset.token = name;
  el.className = CHIP;
  el.title = `{{${name}}}`;
  el.setAttribute("role", "img");
  el.setAttribute("aria-label", aria);
  el.textContent = `{ ${label} }`;
  return el;
}

export function mentionChip(doc: Document, id: string, name: string, text: ChipText): HTMLElement {
  const { label, aria } = text.mention(name);
  const el = doc.createElement("span");
  el.contentEditable = "false";
  el.dataset.mention = id;
  el.dataset.name = name;
  el.className = CHIP;
  el.setAttribute("role", "img");
  el.setAttribute("aria-label", aria);
  el.textContent = label;
  return el;
}

/** A picture on its own line: an empty, non-editable figure that names its key and caption. */
export function pictureNode(doc: Document, picture: Omit<FigureBlock, "t">): HTMLElement {
  const el = doc.createElement("figure");
  el.contentEditable = "false";
  el.dataset.picture = picture.key;
  el.dataset.caption = picture.caption;
  return el;
}

function inlineNodes(
  doc: Document,
  inline: readonly Inline[],
  text: ChipText,
  isHref: HrefCheck,
): Node[] {
  return inline.map((n) => {
    if (n.t === "token") return tokenChip(doc, n.name, text);
    if (n.t === "mention") return mentionChip(doc, n.id, n.name, text);
    let node: Node = doc.createTextNode(n.text);
    const wrap = (tag: string) => {
      const el = doc.createElement(tag);
      el.appendChild(node);
      node = el;
    };
    if (n.marks.includes("underline")) wrap("u");
    if (n.marks.includes("strike")) wrap("s");
    if (n.marks.includes("italic")) wrap("em");
    if (n.marks.includes("bold")) wrap("strong");
    if (n.href && isHref(n.href)) {
      const a = doc.createElement("a");
      a.setAttribute("href", n.href);
      a.appendChild(node);
      node = a;
    }
    return node;
  });
}

function blockNode(doc: Document, b: Block, text: ChipText, isHref: HrefCheck): Node {
  if (b.t === "hr") {
    const hr = doc.createElement("hr");
    hr.contentEditable = "false";
    return hr;
  }
  if (b.t === "figure") return pictureNode(doc, b);
  if (b.t === "ul" || b.t === "ol") {
    const list = doc.createElement(b.t);
    for (const item of b.items) {
      const li = doc.createElement("li");
      for (const n of inlineNodes(doc, item, text, isHref)) li.appendChild(n);
      if (!li.firstChild) li.appendChild(doc.createElement("br"));
      list.appendChild(li);
    }
    return list;
  }
  const el = doc.createElement(b.t === "p" ? "div" : b.t === "quote" ? "blockquote" : b.t);
  for (const n of inlineNodes(doc, b.inline, text, isHref)) el.appendChild(n);
  if (!el.firstChild) el.appendChild(doc.createElement("br"));
  return el;
}

/** Replace the contents of `root` with the document. An empty document leaves it empty. */
export function renderDoc(
  root: HTMLElement,
  model: Doc,
  text: ChipText,
  isHref: HrefCheck = isSafeHref,
): void {
  const doc = root.ownerDocument;
  root.replaceChildren(...model.map((b) => blockNode(doc, b, text, isHref)));
}

// ───────────────────────────── reading ─────────────────────────────

const BLOCK_TAGS = new Set([
  "DIV",
  "P",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "UL",
  "OL",
  "HR",
  "BLOCKQUOTE",
  "FIGURE",
]);
const isElement = (n: Node): n is HTMLElement => n.nodeType === 1;
const isBlockEl = (n: Node) => isElement(n) && BLOCK_TAGS.has(n.tagName);

function marksOf(el: HTMLElement, marks: Mark[]): Mark[] {
  const next = [...marks];
  const add = (m: Mark) => {
    if (!next.includes(m)) next.push(m);
  };
  switch (el.tagName) {
    case "B":
    case "STRONG":
      add("bold");
      break;
    case "I":
    case "EM":
      add("italic");
      break;
    case "U":
      add("underline");
      break;
    case "S":
    case "STRIKE":
    case "DEL":
      add("strike");
      break;
  }
  const s = el.style;
  if (s.fontWeight === "bold" || Number(s.fontWeight) >= 600) add("bold");
  if (s.fontStyle === "italic") add("italic");
  const deco = s.textDecorationLine || s.textDecoration;
  if (deco.includes("underline")) add("underline");
  if (deco.includes("line-through")) add("strike");
  return next;
}

function readInline(
  node: Node,
  marks: Mark[],
  href: string | undefined,
  out: Inline[],
  isHref: HrefCheck,
): void {
  if (node.nodeType === 3) {
    const text = (node.textContent ?? "").replace(ZWSP, "");
    if (text) out.push(href ? { t: "text", text, marks, href } : { t: "text", text, marks });
    return;
  }
  if (!isElement(node)) return;
  if (node.dataset.token) {
    out.push({ t: "token", name: node.dataset.token });
    return;
  }
  if (node.dataset.mention) {
    out.push({
      t: "mention",
      id: node.dataset.mention,
      name: node.dataset.name ?? (node.textContent ?? "").replace(/^@/, ""),
    });
    return;
  }
  if (node.tagName === "BR") return;
  const link = node.tagName === "A" ? node.getAttribute("href") : null;
  const nextHref = link && isHref(link) ? link : href;
  for (const c of node.childNodes) readInline(c, marksOf(node, marks), nextHref, out, isHref);
}

/** One block element (or loose run of nodes) as lines: a `<br>` starts a new line. */
function readLines(nodes: Iterable<Node>, isHref: HrefCheck): Inline[][] {
  const lines: Inline[][] = [[]];
  const current = (): Inline[] => {
    const last = lines.at(-1);
    if (last) return last;
    const fresh: Inline[] = [];
    lines.push(fresh);
    return fresh;
  };
  const walk = (n: Node) => {
    if (isElement(n) && n.tagName === "BR") lines.push([]);
    else if (isElement(n) && (n.dataset.token || n.dataset.mention)) {
      readInline(n, [], undefined, current(), isHref);
    } else if (isElement(n) && !BLOCK_TAGS.has(n.tagName) && n.querySelector("br")) {
      // A mark wrapper holding a <br>: read its children one by one so the break still splits.
      const inner: Inline[][] = readLines(n.childNodes, isHref);
      inner.forEach((l, i) => {
        if (i > 0) lines.push([]);
        const marked: Inline[] = [];
        for (const piece of l) marked.push(piece);
        current().push(...applyWrapper(n, marked, isHref));
      });
    } else readInline(n, [], undefined, current(), isHref);
  };
  for (const n of nodes) walk(n);
  if (lines.length > 1 && lines[lines.length - 1]!.length === 0) lines.pop();
  return lines;
}

/** Re-apply the marks of a wrapper element to inline pieces already read from its children. */
function applyWrapper(el: HTMLElement, pieces: Inline[], isHref: HrefCheck): Inline[] {
  const extra = marksOf(el, []);
  const href = el.tagName === "A" ? el.getAttribute("href") : null;
  return pieces.map((p) => {
    if (p.t !== "text") return p;
    const marks = [...p.marks];
    for (const m of extra) if (!marks.includes(m)) marks.push(m);
    const h = p.href ?? (href && isHref(href) ? href : undefined);
    return h ? { ...p, marks, href: h } : { ...p, marks };
  });
}

/** Every line inside an element, whatever blocks it nests (a quote's lines). */
function nestedLines(el: Element, isHref: HrefCheck): Inline[][] {
  if (![...el.children].some(isBlockEl)) return readLines(el.childNodes, isHref);
  return readBlocks(el, isHref).flatMap((b) =>
    isTextBlock(b) ? [b.inline] : b.t === "ul" || b.t === "ol" ? b.items : [],
  );
}

function readBlocks(root: Element, isHref: HrefCheck): Doc {
  const blocks: Doc = [];
  let loose: Node[] = [];
  const flush = () => {
    if (!loose.length) return;
    for (const line of readLines(loose, isHref)) {
      blocks.push({ t: "p", inline: normaliseInline(line) });
    }
    loose = [];
  };
  for (const n of root.childNodes) {
    if (!isBlockEl(n)) {
      loose.push(n);
      continue;
    }
    flush();
    const el = n as HTMLElement;
    const tag = el.tagName;
    if (tag === "HR") blocks.push({ t: "hr" });
    else if (tag === "FIGURE") {
      // A picture keeps what it names; the view drawn inside it is not text.
      const key = el.dataset.picture ?? "";
      if (key) blocks.push({ t: "figure", key, caption: el.dataset.caption ?? "" });
    } else if (tag === "BLOCKQUOTE") {
      for (const line of nestedLines(el, isHref)) {
        const inline = normaliseInline(line);
        if (inline.length) blocks.push({ t: "quote", inline });
      }
    } else if (tag === "UL" || tag === "OL") {
      const items: Inline[][] = [];
      for (const li of el.querySelectorAll(":scope > li")) {
        const lines = readLines(li.childNodes, isHref);
        items.push(normaliseInline(lines.flat()));
      }
      blocks.push({ t: tag === "UL" ? "ul" : "ol", items });
    } else if ([...el.children].some(isBlockEl)) blocks.push(...readBlocks(el, isHref));
    else {
      const t =
        tag === "H2" ? "h2" : tag === "H1" || tag === "H3" || /^H[4-6]$/.test(tag) ? "h3" : "p";
      for (const line of readLines(el.childNodes, isHref)) {
        blocks.push({ t, inline: normaliseInline(line) });
      }
    }
  }
  flush();
  return blocks;
}

/** The document the editable element holds now. Text such as `{{name}}` stays text. */
export function readDoc(root: HTMLElement, isHref: HrefCheck = isSafeHref): Doc {
  return readBlocks(root, isHref);
}

/** Stored HTML into a document; `{{name}}` of a listed field becomes a chip. */
export function parseHtml(src: string, tokens: readonly RichTextToken[] = []): Doc {
  if (!src.trim()) return [];
  const body = new DOMParser().parseFromString(src, "text/html").body;
  return chipify(readBlocks(body, isSafeHref), tokens);
}

/** Turn `{{name}}` of a listed field inside text runs into field chips. */
export function chipify(doc: Doc, tokens: readonly RichTextToken[]): Doc {
  if (!tokens.length) return doc;
  const known = new Set(tokens.map((t) => t.name));
  const one = (inline: Inline[]): Inline[] =>
    normaliseInline(
      inline.flatMap((n) => (n.t === "text" ? splitTokens(n.text, known, n.marks, n.href) : [n])),
    );
  return doc.map((b) =>
    isTextBlock(b)
      ? { ...b, inline: one(b.inline) }
      : b.t === "ul" || b.t === "ol"
        ? { ...b, items: b.items.map(one) }
        : b,
  );
}
