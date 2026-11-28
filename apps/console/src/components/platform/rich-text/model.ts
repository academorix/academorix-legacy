/*
 * The rich text document model (R1-41). Pure: no React, no DOM, so it runs under `node:test`.
 *
 * One small document (blocks of inline runs, field chips and mentions) and three adapters, so a
 * call site keeps storing what it stores today:
 *   - "text"     the plain text with `{{field}}` the server renders (announcements, notification
 *                copy, marketing copy, SMS). Paragraphs are lines, no formatting.
 *   - "markdown" a small dialect: ## ### - 1. --- ** * ~~ [t](url); a mention is
 *                `[@Name](mention:ID)`; underline is not stored.
 *   - "html"     p h2 h3 ul ol li hr strong em u s a; a mention is `<span data-mention="ID">`.
 *   - an adapter (`RichTextAdapter`): a caller's own stored format, such as a website post's small
 *                markup; it may also hold a quote and pictures, which the three above can't.
 * A field token is always `{{name}}` in the stored content, in every format; only names the
 * caller lists (the ones the server accepts) become chips.
 */

export type Mark = "bold" | "italic" | "underline" | "strike";
export type RichTextFormat = "text" | "markdown" | "html" | RichTextAdapter;

export interface TextRun {
  t: "text";
  text: string;
  marks: Mark[];
  href?: string;
}
export interface TokenNode {
  t: "token";
  name: string;
}
export interface MentionNode {
  t: "mention";
  id: string;
  name: string;
}
export type Inline = TextRun | TokenNode | MentionNode;
export type TextBlock =
  | { t: "p"; inline: Inline[] }
  | { t: "h2"; inline: Inline[] }
  | { t: "h3"; inline: Inline[] }
  | { t: "quote"; inline: Inline[] };
export type ListBlock = { t: "ul"; items: Inline[][] } | { t: "ol"; items: Inline[][] };
/** A stored picture on its own line: the caller's key and its caption (drawn by the caller). */
export interface FigureBlock {
  t: "figure";
  key: string;
  caption: string;
}
export type Block = TextBlock | ListBlock | FigureBlock | { t: "hr" };
export type Doc = Block[];

/** Whether a block holds a line of inline content (a paragraph, a heading or a quote). */
export const isTextBlock = (b: Block): b is TextBlock =>
  b.t === "p" || b.t === "h2" || b.t === "h3" || b.t === "quote";

/**
 * A caller's own stored format: how its text becomes the editor's document and back. Both ways
 * must be total (anything the format can't hold keeps its words).
 */
export interface RichTextAdapter {
  parse: (src: string) => Doc;
  serialise: (doc: Doc) => string;
  /** The format holds a quote block. */
  quote?: boolean;
  /** The format holds pictures on their own line. */
  pictures?: boolean;
  /** The links the format keeps. Default: https, http, mailto and tel (`isSafeHref`). */
  isHref?: (href: string) => boolean;
}

/** One field the server renders: `{{name}}`. `sample` stands in for its length and preview. */
export interface RichTextToken {
  name: string;
  label: string;
  sample?: string;
}

// ───────────────────────────── capabilities ─────────────────────────────

export interface RichTextCapabilities {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  link: boolean;
  /** A heading (h2). */
  headings: boolean;
  /** A second heading level (h3), with `headings`. */
  subheadings: boolean;
  lists: boolean;
  divider: boolean;
  /** A quote block (only a format that holds one: an adapter with `quote`). */
  quote: boolean;
  /** Pictures on their own line (only an adapter with `pictures`, and the caller draws them). */
  pictures: boolean;
  /** An Undo button in the toolbar (the keyboard's undo works everywhere). */
  undo: boolean;
  tokens: boolean;
  mentions: boolean;
}

const NONE: RichTextCapabilities = {
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  link: false,
  headings: false,
  subheadings: false,
  lists: false,
  divider: false,
  quote: false,
  pictures: false,
  undo: false,
  tokens: false,
  mentions: false,
};

/** What each kind of destination can carry: an SMS has no marks, a family email has them all. */
export const RICH_TEXT_PRESETS = {
  /** Push, in-app, SMS: fields only. */
  sms: { ...NONE, tokens: true },
  /** Announcements and notes: plain wording, fields, people. */
  plain: { ...NONE, tokens: true, mentions: true },
  /** Messages: light formatting. */
  message: {
    ...NONE,
    bold: true,
    italic: true,
    link: true,
    lists: true,
    tokens: true,
    mentions: true,
  },
  /** A family email. */
  email: {
    bold: true,
    italic: true,
    underline: true,
    strike: true,
    link: true,
    headings: true,
    subheadings: true,
    lists: true,
    divider: true,
    quote: false,
    pictures: false,
    undo: false,
    tokens: true,
    mentions: true,
  },
} as const satisfies Record<string, RichTextCapabilities>;
export type RichTextPreset = keyof typeof RICH_TEXT_PRESETS;

/**
 * The capabilities the editor really offers: what the caller asks for, cut to what the stored
 * format can carry, so a saved value never loses what the person saw.
 */
export function effectiveCapabilities(
  asked: RichTextPreset | Partial<RichTextCapabilities> | undefined,
  format: RichTextFormat,
): RichTextCapabilities {
  const base: RichTextCapabilities =
    typeof asked === "string" ? RICH_TEXT_PRESETS[asked] : { ...RICH_TEXT_PRESETS.plain, ...asked };
  if (format === "text") {
    return { ...NONE, tokens: base.tokens, mentions: base.mentions };
  }
  const subheadings = base.headings && base.subheadings;
  if (typeof format === "object") {
    return {
      ...base,
      subheadings,
      quote: base.quote && format.quote === true,
      pictures: base.pictures && format.pictures === true,
    };
  }
  const builtIn = { ...base, subheadings, quote: false, pictures: false };
  return format === "markdown" ? { ...builtIn, underline: false } : builtIn;
}

/** The links a stored format keeps. */
export const hrefCheck = (format: RichTextFormat): ((href: string) => boolean) =>
  typeof format === "object" && format.isHref ? format.isHref : isSafeHref;

// ───────────────────────────── helpers ─────────────────────────────

const TOKEN = /\{\{\s*([^{}]*?)\s*\}\}/g;

/** Every `{{name}}` in a stored text, in order, duplicates kept once. */
export function tokensIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(TOKEN)) {
    const name = m[1] ?? "";
    if (!out.includes(name)) out.push(name);
  }
  return out;
}

/** Names in the text the server would refuse (not in the list the caller gave). */
export function unknownTokens(text: string, tokens: readonly RichTextToken[]): string[] {
  const known = new Set(tokens.map((t) => t.name));
  return tokensIn(text).filter((n) => !known.has(n));
}

const sameMarks = (a: readonly Mark[], b: readonly Mark[]) =>
  a.length === b.length && a.every((m) => b.includes(m));

/** Merge neighbouring runs with the same marks and link, drop empty ones. */
export function normaliseInline(inline: readonly Inline[]): Inline[] {
  const out: Inline[] = [];
  for (const n of inline) {
    if (n.t === "text") {
      if (!n.text) continue;
      const last = out[out.length - 1];
      if (last?.t === "text" && sameMarks(last.marks, n.marks) && last.href === n.href) {
        last.text += n.text;
        continue;
      }
      out.push({ ...n, marks: [...n.marks] });
    } else out.push({ ...n });
  }
  return out;
}

export const isEmptyDoc = (doc: Doc): boolean =>
  doc.every((b) =>
    isTextBlock(b)
      ? b.inline.length === 0
      : b.t === "hr" || b.t === "figure"
        ? false
        : b.items.every((i) => i.length === 0),
  );

const run = (text: string, marks: Mark[] = [], href?: string): TextRun =>
  href ? { t: "text", text, marks, href } : { t: "text", text, marks };

/** Split a plain string into text runs and field chips (only names in `known` become chips). */
export function splitTokens(
  text: string,
  known: ReadonlySet<string>,
  marks: Mark[] = [],
  href?: string,
): Inline[] {
  const out: Inline[] = [];
  let at = 0;
  for (const m of text.matchAll(TOKEN)) {
    const name = m[1] ?? "";
    if (!known.has(name)) continue;
    const i = m.index ?? 0;
    if (i > at) out.push(run(text.slice(at, i), marks, href));
    out.push({ t: "token", name });
    at = i + m[0].length;
  }
  if (at < text.length) out.push(run(text.slice(at), marks, href));
  return out;
}

const knownSet = (tokens: readonly RichTextToken[]) => new Set(tokens.map((t) => t.name));

// ───────────────────────────── text ─────────────────────────────

export function parseText(src: string, tokens: readonly RichTextToken[] = []): Doc {
  if (!src) return [];
  const known = knownSet(tokens);
  return src
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => ({ t: "p" as const, inline: normaliseInline(splitTokens(line, known)) }));
}

export interface SerialiseTextOptions {
  /** How a field is written; default `{{name}}`. The counter passes the sample instead. */
  token?: (name: string) => string;
  /** How a mention is written; default `@Name`. */
  mention?: (m: MentionNode) => string;
}

const inlineText = (inline: readonly Inline[], o: SerialiseTextOptions): string =>
  inline
    .map((n) =>
      n.t === "text"
        ? n.text
        : n.t === "token"
          ? (o.token?.(n.name) ?? `{{${n.name}}}`)
          : (o.mention?.(n) ?? `@${n.name}`),
    )
    .join("");

export function serialiseText(doc: Doc, o: SerialiseTextOptions = {}): string {
  const lines: string[] = [];
  for (const b of doc) {
    if (b.t === "hr") lines.push("---");
    else if (b.t === "figure") continue;
    else if (b.t === "ul") for (const i of b.items) lines.push(`- ${inlineText(i, o)}`);
    else if (b.t === "ol") b.items.forEach((i, k) => lines.push(`${k + 1}. ${inlineText(i, o)}`));
    else lines.push(inlineText(b.inline, o));
  }
  return lines.join("\n");
}

/** The text a reader sees once fields are filled with their samples (the counter's input). */
export function visibleText(doc: Doc, tokens: readonly RichTextToken[]): string {
  const sample = new Map(tokens.map((t) => [t.name, t.sample ?? t.label]));
  return serialiseText(doc, { token: (n) => sample.get(n) ?? `{{${n}}}` });
}

// ───────────────────────────── markdown ─────────────────────────────

const escapeMd = (s: string) => s.replace(/([\\*_~[\]`])/g, "\\$1");
const MD_UNESCAPE = /\\([\\*_~[\]`\-#.])/g;

const SAFE_HREF = /^(https?:|mailto:|tel:)/i;
export const isSafeHref = (href: string) => SAFE_HREF.test(href.trim());

function inlineMd(inline: readonly Inline[]): string {
  return inline
    .map((n) => {
      if (n.t === "token") return `{{${n.name}}}`;
      if (n.t === "mention") return `[@${escapeMd(n.name)}](mention:${n.id})`;
      let s = escapeMd(n.text);
      if (n.marks.includes("strike")) s = `~~${s}~~`;
      if (n.marks.includes("italic")) s = `*${s}*`;
      if (n.marks.includes("bold")) s = `**${s}**`;
      if (n.href && isSafeHref(n.href)) s = `[${s}](${n.href})`;
      return s;
    })
    .join("");
}

/** A paragraph that would read as a block marker gets its first marker character escaped. */
const guardLead = (s: string) =>
  s.replace(/^(---$)|^(#{1,3} )|^(-)( )|^(\d+)(\. )/, (m, hr, h, dash, sp, num, dot) =>
    hr ? `\\${m}` : h ? `\\${m}` : dash ? `\\-${sp}` : `${num}\\${dot}`,
  );

export function serialiseMarkdown(doc: Doc): string {
  return doc
    .filter((b) => b.t !== "figure")
    .map((b) => {
      if (b.t === "hr") return "---";
      if (b.t === "h2") return `## ${inlineMd(b.inline)}`;
      if (b.t === "h3") return `### ${inlineMd(b.inline)}`;
      if (b.t === "ul") return b.items.map((i) => `- ${inlineMd(i)}`).join("\n");
      if (b.t === "ol") return b.items.map((i, k) => `${k + 1}. ${inlineMd(i)}`).join("\n");
      return guardLead(inlineMd(b.inline));
    })
    .join("\n\n");
}

function parseInlineMd(src: string, known: ReadonlySet<string>, marks0: Mark[] = []): Inline[] {
  const out: Inline[] = [];
  let marks = [...marks0];
  let buf = "";
  const flush = () => {
    if (buf) out.push(...splitTokens(buf, known, [...marks]));
    buf = "";
  };
  const toggle = (m: Mark) => {
    flush();
    marks = marks.includes(m) ? marks.filter((x) => x !== m) : [...marks, m];
  };
  for (let i = 0; i < src.length;) {
    const c = src[i] ?? "";
    if (c === "\\" && i + 1 < src.length && /[\\*_~[\]`\-#.]/.test(src[i + 1] ?? "")) {
      buf += src[i + 1];
      i += 2;
    } else if (c === "[") {
      const m = /^\[((?:\\.|[^\]\\])*)\]\(([^)\s]+)\)/.exec(src.slice(i));
      if (m) {
        flush();
        const label = m[1] ?? "";
        const href = m[2] ?? "";
        if (href.startsWith("mention:")) {
          out.push({
            t: "mention",
            id: href.slice(8),
            name: label.replace(MD_UNESCAPE, "$1").replace(/^@/, ""),
          });
        } else if (isSafeHref(href)) {
          for (const n of parseInlineMd(label, known, marks)) {
            out.push(n.t === "text" ? { ...n, href } : n);
          }
        } else out.push(...parseInlineMd(label, known, marks));
        i += m[0].length;
      } else {
        buf += c;
        i += 1;
      }
    } else if (src.startsWith("**", i)) {
      toggle("bold");
      i += 2;
    } else if (src.startsWith("~~", i)) {
      toggle("strike");
      i += 2;
    } else if (c === "*") {
      toggle("italic");
      i += 1;
    } else {
      buf += c;
      i += 1;
    }
  }
  flush();
  return normaliseInline(out);
}

export function parseMarkdown(src: string, tokens: readonly RichTextToken[] = []): Doc {
  if (!src.trim()) return [];
  const known = knownSet(tokens);
  const doc: Doc = [];
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  let para: string[] = [];
  const endPara = () => {
    if (para.length) doc.push({ t: "p", inline: parseInlineMd(para.join(" "), known) });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const list = /^(-|\d+\.) (.*)$/.exec(line);
    if (!line.trim()) endPara();
    else if (line === "---") {
      endPara();
      doc.push({ t: "hr" });
    } else if (/^#{2} /.test(line) || /^#{3} /.test(line)) {
      endPara();
      doc.push({
        t: line.startsWith("###") ? "h3" : "h2",
        inline: parseInlineMd(line.replace(/^#{2,3} /, ""), known),
      });
    } else if (list) {
      endPara();
      const ordered = list[1] !== "-";
      const last = doc[doc.length - 1];
      const item = parseInlineMd(list[2] ?? "", known);
      if (last && (last.t === "ul" || last.t === "ol") && (last.t === "ol") === ordered) {
        last.items.push(item);
      } else doc.push({ t: ordered ? "ol" : "ul", items: [item] });
    } else para.push(line);
  }
  endPara();
  return doc;
}

// ───────────────────────────── html ─────────────────────────────

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function inlineHtml(inline: readonly Inline[]): string {
  return inline
    .map((n) => {
      if (n.t === "token") return `{{${n.name}}}`;
      if (n.t === "mention")
        return `<span data-mention="${escapeHtml(n.id)}">@${escapeHtml(n.name)}</span>`;
      let s = escapeHtml(n.text);
      if (n.marks.includes("underline")) s = `<u>${s}</u>`;
      if (n.marks.includes("strike")) s = `<s>${s}</s>`;
      if (n.marks.includes("italic")) s = `<em>${s}</em>`;
      if (n.marks.includes("bold")) s = `<strong>${s}</strong>`;
      if (n.href && isSafeHref(n.href)) s = `<a href="${escapeHtml(n.href)}">${s}</a>`;
      return s;
    })
    .join("");
}

export function serialiseHtml(doc: Doc): string {
  return doc
    .map((b) => {
      if (b.t === "hr") return "<hr>";
      if (b.t === "figure") return "";
      if (b.t === "ul" || b.t === "ol") {
        return `<${b.t}>${b.items.map((i) => `<li>${inlineHtml(i)}</li>`).join("")}</${b.t}>`;
      }
      const tag = b.t === "quote" ? "p" : b.t;
      return `<${tag}>${inlineHtml(b.inline)}</${tag}>`;
    })
    .join("");
}

// ───────────────────────────── by format ─────────────────────────────

export function serialiseDoc(doc: Doc, format: RichTextFormat): string {
  if (isEmptyDoc(doc) && format !== "text") return "";
  if (typeof format === "object") return format.serialise(doc);
  return format === "text"
    ? serialiseText(doc)
    : format === "markdown"
      ? serialiseMarkdown(doc)
      : serialiseHtml(doc);
}

/** Every mention's user id in a document, once each, in order. */
export function mentionIds(doc: Doc): string[] {
  const out: string[] = [];
  const see = (inline: readonly Inline[]) => {
    for (const n of inline) if (n.t === "mention" && !out.includes(n.id)) out.push(n.id);
  };
  for (const b of doc) {
    if (b.t === "ul" || b.t === "ol") b.items.forEach(see);
    else if (isTextBlock(b)) see(b.inline);
  }
  return out;
}

// ───────────────────────────── counter ─────────────────────────────

const GSM_BASIC =
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const GSM_EXTENDED = "^{}\\[~]|€";

export interface SmsCount {
  encoding: "gsm" | "ucs2";
  /** Characters as the carrier counts them (an extended GSM character is two). */
  units: number;
  segments: number;
  perSegment: number;
}

/** SMS length: GSM-7 160 / 153 per part; anything else (Arabic, Russian, emoji) UCS-2 70 / 67. */
export function smsSegments(text: string): SmsCount {
  let gsm = true;
  let units7 = 0;
  for (const ch of text) {
    if (GSM_BASIC.includes(ch)) units7 += 1;
    else if (GSM_EXTENDED.includes(ch)) units7 += 2;
    else {
      gsm = false;
      break;
    }
  }
  const encoding = gsm ? "gsm" : "ucs2";
  const units = gsm ? units7 : text.length;
  const [single, multi] = gsm ? [160, 153] : [70, 67];
  const segments = units === 0 ? 0 : units <= single ? 1 : Math.ceil(units / multi);
  return { encoding, units, segments, perSegment: segments > 1 ? multi : single };
}

export type RichTextLimit =
  | { kind: "characters"; max: number; hard?: boolean }
  | { kind: "sms"; maxSegments?: number };

export interface CounterState {
  kind: "characters" | "sms";
  count: number;
  max: number;
  over: boolean;
  /** SMS only. */
  sms?: SmsCount;
}

export function counterState(
  visible: string,
  limit: RichTextLimit | undefined,
): CounterState | null {
  if (!limit) return null;
  if (limit.kind === "characters") {
    const count = [...visible].length;
    return { kind: "characters", count, max: limit.max, over: count > limit.max };
  }
  const sms = smsSegments(visible);
  const max = limit.maxSegments ?? 3;
  return { kind: "sms", count: sms.units, max, over: sms.segments > max, sms };
}

// ───────────────────────────── suggestions ─────────────────────────────

export interface ActiveTrigger {
  char: "@" | "/";
  query: string;
  /** Characters to delete before the caret (the trigger and the query). */
  length: number;
}

/**
 * The `@` or `/` the caret sits after, from the text before the caret in the current text node.
 * A trigger must start the line or follow a space, so an address like a@b never opens a menu.
 * A mention query may hold one space ("@Sara Al").
 */
export function activeTrigger(before: string): ActiveTrigger | null {
  const slash = /(?:^|\s)(\/)([\p{L}\p{N}_-]*)$/u.exec(before);
  if (slash) {
    const query = slash[2] ?? "";
    return { char: "/", query, length: query.length + 1 };
  }
  const at = /(?:^|\s)(@)([\p{L}\p{N}_'-]+(?: [\p{L}\p{N}_'-]*)?)?$/u.exec(before);
  if (at) {
    const query = at[2] ?? "";
    return { char: "@", query, length: query.length + 1 };
  }
  return null;
}

/** Lower case, no accents or Arabic marks, so "Sára" finds "sara". */
export const fold = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase();

/** Items whose label or keywords contain the query; ones that start with it first. */
export function filterItems<T extends { label: string; keywords?: readonly string[] }>(
  items: readonly T[],
  query: string,
): T[] {
  const q = fold(query.trim());
  if (!q) return [...items];
  const rank = (i: T): number => {
    const label = fold(i.label);
    if (label.startsWith(q)) return 0;
    if (label.split(/\s+/).some((w) => w.startsWith(q))) return 1;
    if (label.includes(q)) return 2;
    if (i.keywords?.some((k) => fold(k).includes(q))) return 3;
    return -1;
  };
  return items
    .map((item, at) => ({ item, at, r: rank(item) }))
    .filter((x) => x.r >= 0)
    .sort((a, b) => a.r - b.r || a.at - b.at)
    .map((x) => x.item);
}

/** Arrow-key movement in a menu, wrapping at both ends. */
export const moveIndex = (at: number, step: 1 | -1, size: number): number =>
  size === 0 ? 0 : (at + step + size) % size;
