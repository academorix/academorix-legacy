/*
 * The safe subset a policy's text may use (board SitePolicies, "Writing a policy"): headings, bold,
 * links and lists, written as plain text in a policy's paragraphs and drawn by the policy page as
 * elements, never as HTML (a `<` or `>` is refused by the server and would be text here anyway).
 *
 *   ### Heading        a smaller heading inside a section
 *   - item             a list (consecutive lines; or a paragraph that is all items)
 *   **bold**           bold
 *   [words](address)   a link: https, mailto, tel, or a page of the site (`/refunds`); anything else
 *                      stays plain text
 *
 * One grammar with the server: the checks that refuse a draft or a publish are
 * `policyRichProblems` / `policySafeHref` in `@academorix/domain` (site-words.ts). The address rule
 * and the link and heading shapes here are the same expressions, character for character (a test
 * reads both files and compares them), so whatever the server lets through is drawn here as the
 * mark it was written as; a mark that does not pass (older text, a link that is not safe) stays
 * words. Bold may hold a link (`**see [the terms](/terms)**`), as the server allows.
 *
 * Pure: the page and the tests load this file (so no value import: the domain file is the other
 * half and the test compares them).
 */

export type Inline =
  | { kind: "text"; text: string }
  | { kind: "bold"; text: string; parts: Inline[] }
  | { kind: "link"; text: string; href: string; external: boolean };

export type Block =
  | { kind: "p"; parts: Inline[] }
  | { kind: "h"; parts: Inline[] }
  | { kind: "ul"; items: Inline[][] };

/** A link's address when it may be drawn as one: its text stays plain otherwise (= `policySafeHref`). */
export function safeHref(raw: string): { href: string; external: boolean } | null {
  const href = raw.trim();
  if (/^https:\/\/[^\s<>"']+$/i.test(href)) return { href, external: true };
  if (/^mailto:[^\s<>"']+$/i.test(href) || /^tel:[+\d][\d\s().-]*$/i.test(href))
    return { href, external: false };
  if (/^\/(?!\/)[^\s<>"']*$/.test(href)) return { href, external: false };
  return null;
}

/** `[words](address)`: the server's own shape (`policyRichProblems`), then bold. */
const LINK = /\[([^\]]*)\]\(([^)]*)\)/g;
const TOKEN = /\[([^\]]*)\]\(([^)]*)\)|\*\*(.+?)\*\*/g;

/** One line's bold and links. `bold` is false inside bold (no nesting). */
export function inline(line: string, bold = true): Inline[] {
  const out: Inline[] = [];
  let at = 0;
  for (const m of line.matchAll(bold ? TOKEN : LINK)) {
    const i = m.index ?? 0;
    if (i > at) out.push({ kind: "text", text: line.slice(at, i) });
    if (m[3] !== undefined) {
      const parts = inline(m[3], false);
      out.push({ kind: "bold", text: plainOf(parts), parts });
    } else {
      const words = m[1] ?? "";
      const ok = words.trim() ? safeHref(m[2] ?? "") : null;
      if (ok) out.push({ kind: "link", text: words, ...ok });
      else out.push({ kind: "text", text: words });
    }
    at = i + m[0].length;
  }
  if (at < line.length) out.push({ kind: "text", text: line.slice(at) });
  return out;
}

const plainOf = (parts: readonly Inline[]) => parts.map((p) => p.text).join("");

const ITEM = /^[-•]\s+(.*)$/;

/** A section's paragraphs as blocks: a heading line, a run of list lines, or a paragraph. */
export function policyBlocks(paragraphs: readonly string[]): Block[] {
  const out: Block[] = [];
  for (const para of paragraphs) {
    let items: Inline[][] = [];
    let text: string[] = [];
    const flushItems = () => {
      if (items.length) out.push({ kind: "ul", items });
      items = [];
    };
    const flushText = () => {
      if (text.length) out.push({ kind: "p", parts: inline(text.join(" ")) });
      text = [];
    };
    for (const raw of para.split("\n")) {
      const line = raw.trim();
      if (!line) {
        flushItems();
        flushText();
        continue;
      }
      const item = ITEM.exec(line);
      if (item) {
        flushText();
        items.push(inline(item[1] ?? ""));
      } else if (line.startsWith("### ")) {
        flushItems();
        flushText();
        out.push({ kind: "h", parts: inline(line.slice(4)) });
      } else {
        flushItems();
        text.push(line);
      }
    }
    flushItems();
    flushText();
  }
  return out;
}

/** The text of blocks without any marks (the page's meta description). */
export function plainText(blocks: readonly Block[]): string {
  const of = plainOf;
  return blocks
    .map((b) => (b.kind === "ul" ? b.items.map(of).join(" ") : of(b.parts)))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}
