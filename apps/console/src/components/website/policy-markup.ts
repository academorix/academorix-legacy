/*
 * The safe subset a policy's text may use, written as plain text in its paragraphs (board
 * SitePolicies "Writing a policy"; the same grammar the public policy page reads):
 *   ### Heading        a smaller heading inside a section
 *   - item             a list (consecutive lines)
 *   **bold**           bold
 *   [words](address)   a link: https, mailto, tel or a page of the site (/refunds)
 * Never HTML: the server refuses `<` and `>`. Pure, so the editor's toolbar and its preview (and
 * a test) load this file without React.
 */

import { policySafeHref, type SitePolicyProblem } from "@academorix/domain";

export type PolicyInline =
  | { kind: "text"; text: string }
  | { kind: "bold"; text: string }
  | { kind: "link"; text: string; href: string };

export type PolicyBlock =
  | { kind: "p"; parts: PolicyInline[] }
  | { kind: "h"; parts: PolicyInline[] }
  | { kind: "ul"; items: PolicyInline[][] };

/** True when an address may be drawn as a link. */
export function safePolicyHref(raw: string): boolean {
  return policySafeHref(raw) !== null;
}

const TOKEN = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;

export function policyInline(line: string): PolicyInline[] {
  const out: PolicyInline[] = [];
  let at = 0;
  for (const m of line.matchAll(TOKEN)) {
    const i = m.index ?? 0;
    if (i > at) out.push({ kind: "text", text: line.slice(at, i) });
    if (m[1] !== undefined) out.push({ kind: "bold", text: m[1] });
    else if (safePolicyHref(m[3] ?? "")) out.push({ kind: "link", text: m[2] ?? "", href: m[3]! });
    else out.push({ kind: "text", text: m[2] ?? "" });
    at = i + m[0].length;
  }
  if (at < line.length) out.push({ kind: "text", text: line.slice(at) });
  return out;
}

/** One paragraph as blocks: `### ` lines are headings, `- ` lines a list, the rest text. */
export function policyBlocks(paragraph: string): PolicyBlock[] {
  const out: PolicyBlock[] = [];
  let list: PolicyInline[][] | null = null;
  let text: string[] = [];
  const flushText = () => {
    if (text.length) out.push({ kind: "p", parts: policyInline(text.join(" ")) });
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
      out.push({ kind: "h", parts: policyInline(line.slice(4)) });
    } else if (line.startsWith("- ")) {
      flushText();
      (list ??= []).push(policyInline(line.slice(2)));
    } else {
      flushList();
      text.push(line);
    }
  }
  flushText();
  flushList();
  return out;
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

// --- what a refused save or publish names ---------------------------------------------------

const POLICY_PROBLEMS: readonly SitePolicyProblem[] = [
  "title_missing",
  "title_long",
  "sections_none",
  "sections_many",
  "section_id_invalid",
  "section_id_duplicate",
  "heading_long",
  "paragraph_long",
  "paragraphs_many",
  "text_missing",
  "has_markup",
  "link_unsafe",
  "link_malformed",
  "bold_unclosed",
  "heading_unsupported",
];

/**
 * The problem a refused save or publish named ("policy: link_unsafe", "... written in all three
 * languages: bold_unclosed"): the code is the end of the server's text. null for anything else.
 */
export function policyProblemOf(e: unknown): SitePolicyProblem | null {
  const text = typeof e === "object" && e !== null ? (e as { message?: unknown }).message : null;
  if (typeof text !== "string") return null;
  const code = /(?:^|[:\s])([a-z_]+)\s*$/.exec(text)?.[1];
  return POLICY_PROBLEMS.find((p) => p === code) ?? null;
}
