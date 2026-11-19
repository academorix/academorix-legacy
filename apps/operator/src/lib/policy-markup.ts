/*
 * The safe subset a policy template's paragraphs may use (the same grammar the server checks and
 * every academy site draws): `### Heading`, `- item`, `**bold**`, `[words](address)`. Never HTML.
 * Pure, so the editor's toolbar and its preview load this file without React. What is allowed is
 * the domain's (`policySafeHref`, `policyRichProblems`), handed in as `safe` so this file has no
 * runtime import; it only reads and edits the text.
 */

export type PolicyInline =
  | { kind: "text"; text: string }
  | { kind: "bold"; text: string }
  | { kind: "link"; text: string; href: string };

export type PolicyBlock =
  | { kind: "p"; parts: PolicyInline[] }
  | { kind: "h"; parts: PolicyInline[] }
  | { kind: "ul"; items: PolicyInline[][] };

const TOKEN = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;

/** Whether an address may be drawn as a link (the domain's `policySafeHref` answers it). */
export type SafeHref = (address: string) => boolean;

export function policyInline(line: string, safe: SafeHref): PolicyInline[] {
  const out: PolicyInline[] = [];
  let at = 0;
  for (const m of line.matchAll(TOKEN)) {
    const i = m.index ?? 0;
    if (i > at) out.push({ kind: "text", text: line.slice(at, i) });
    if (m[1] !== undefined) out.push({ kind: "bold", text: m[1] });
    else if (safe(m[3] ?? "")) out.push({ kind: "link", text: m[2] ?? "", href: m[3]! });
    else out.push({ kind: "text", text: m[2] ?? "" });
    at = i + m[0].length;
  }
  if (at < line.length) out.push({ kind: "text", text: line.slice(at) });
  return out;
}

/** One paragraph as blocks: `### ` lines are headings, `- ` lines a list, the rest text. */
export function policyBlocks(paragraph: string, safe: SafeHref): PolicyBlock[] {
  const out: PolicyBlock[] = [];
  let list: PolicyInline[][] | null = null;
  let text: string[] = [];
  const flushText = () => {
    if (text.length) out.push({ kind: "p", parts: policyInline(text.join(" "), safe) });
    text = [];
  };
  const flushList = () => {
    if (list) out.push({ kind: "ul", items: list });
    list = null;
  };
  for (const raw of paragraph.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("### ")) {
      flushText();
      flushList();
      out.push({ kind: "h", parts: policyInline(line.slice(4), safe) });
    } else if (line.startsWith("- ")) {
      flushText();
      (list ??= []).push(policyInline(line.slice(2), safe));
    } else {
      flushList();
      text.push(line);
    }
  }
  flushText();
  flushList();
  return out;
}

/** The blocks of a whole section text: paragraphs are separated by a blank line. */
export function policyTextBlocks(text: string, safe: SafeHref): PolicyBlock[] {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .flatMap((p) => policyBlocks(p, safe));
}

export interface Edit {
  value: string;
  from: number;
  to: number;
}

/** Wrap the selection (or a placeholder word) in `before` / `after`. */
export function wrapSelection(
  value: string,
  from: number,
  to: number,
  before: string,
  after: string,
  placeholder: string,
): Edit {
  const chosen = value.slice(from, to) || placeholder;
  const next = value.slice(0, from) + before + chosen + after + value.slice(to);
  return { value: next, from: from + before.length, to: from + before.length + chosen.length };
}

/** Start each selected line with `prefix` (a heading or a list item), once. */
export function prefixLines(value: string, from: number, to: number, prefix: string): Edit {
  const start = value.lastIndexOf("\n", from - 1) + 1;
  const endAt = value.indexOf("\n", to);
  const end = endAt === -1 ? value.length : endAt;
  const lines = value.slice(start, end).split("\n");
  const done = lines.map((l) => (l.startsWith(prefix) || !l.trim() ? l : prefix + l));
  const next = value.slice(0, start) + done.join("\n") + value.slice(end);
  return { value: next, from: start, to: start + done.join("\n").length };
}
