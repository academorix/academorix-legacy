/**
 * Template body format (ADR 0031): plain text with a small Markdown subset — `# ` heading
 * lines, `- ` bullet lines, `**bold**` spans, blank lines between paragraphs. The stored body
 * stays plain text, so `signingCanonical` and every signed hash are unchanged; renderers
 * (console preview, mobile signing screen) read it through `templateBlocks`. Anything else
 * renders as the literal text the signer agreed to.
 */

export interface TemplateInline {
  text: string;
  bold: boolean;
}

export type TemplateBlock =
  | { kind: "heading"; inline: TemplateInline[] }
  | { kind: "paragraph"; inline: TemplateInline[] }
  | { kind: "list"; items: TemplateInline[][] };

/** `**bold**` spans in one line or paragraph; unmatched `**` stays literal. */
export function templateInline(text: string): TemplateInline[] {
  const out: TemplateInline[] = [];
  let last = 0;
  for (const m of text.matchAll(/\*\*(.+?)\*\*/g)) {
    const i = m.index ?? 0;
    if (i > last) out.push({ text: text.slice(last, i), bold: false });
    out.push({ text: m[1]!, bold: true });
    last = i + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), bold: false });
  return out;
}

/** The body as blocks to render. Paragraph lines keep their line breaks (`\n`). */
export function templateBlocks(body: string): TemplateBlock[] {
  const blocks: TemplateBlock[] = [];
  let para: string[] = [];
  let list: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ kind: "paragraph", inline: templateInline(para.join("\n")) });
    if (list.length) blocks.push({ kind: "list", items: list.map(templateInline) });
    para = [];
    list = [];
  };
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      flush();
    } else if (line.startsWith("# ")) {
      flush();
      blocks.push({ kind: "heading", inline: templateInline(line.slice(2).trim()) });
    } else if (line.startsWith("- ")) {
      if (para.length) flush();
      list.push(line.slice(2).trim());
    } else {
      if (list.length) flush();
      para.push(line);
    }
  }
  flush();
  return blocks;
}

/** A body edit plus where the cursor / selection lands afterwards. */
export interface TemplateEdit {
  body: string;
  start: number;
  end: number;
}

/** Replace the selection with `text` (a field such as `{athlete}`); the cursor lands after it. */
export function insertAtSelection(
  body: string,
  start: number,
  end: number,
  text: string,
): TemplateEdit {
  const at = body.slice(0, start) + text;
  return { body: at + body.slice(end), start: at.length, end: at.length };
}

/** Wrap the selection in `**`; with nothing selected, insert an empty pair with the cursor inside. */
export function toggleBold(body: string, start: number, end: number): TemplateEdit {
  const sel = body.slice(start, end);
  if (body.slice(start - 2, start) === "**" && body.slice(end, end + 2) === "**")
    return {
      body: body.slice(0, start - 2) + sel + body.slice(end + 2),
      start: start - 2,
      end: end - 2,
    };
  return {
    body: `${body.slice(0, start)}**${sel}**${body.slice(end)}`,
    start: start + 2,
    end: end + 2,
  };
}

/** Add `prefix` (`# ` or `- `) to every line the selection touches, or remove it if all have it. */
export function toggleLinePrefix(
  body: string,
  start: number,
  end: number,
  prefix: "# " | "- ",
): TemplateEdit {
  // start 0: lastIndexOf(-1) would still match a "\n" at index 0.
  const from = start === 0 ? 0 : body.lastIndexOf("\n", start - 1) + 1;
  const nl = body.indexOf("\n", end);
  const to = nl === -1 ? body.length : nl;
  const lines = body.slice(from, to).split("\n");
  const remove = lines.every((l) => l.startsWith(prefix));
  const next = lines.map((l) => (remove ? l.slice(prefix.length) : prefix + l)).join("\n");
  const shift = remove ? -prefix.length : prefix.length;
  return {
    body: body.slice(0, from) + next + body.slice(to),
    start: Math.max(from, start + shift),
    end: from + next.length - (to - end),
  };
}
