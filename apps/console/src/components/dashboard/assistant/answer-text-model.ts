/*
 * The answer text's blocks (answer-text.tsx), pure: paragraphs, bullet and numbered lists and
 * heading lines. No HTML is ever produced from the model's text.
 */

export type AnswerBlock =
  | { kind: "p"; lines: string[] }
  | { kind: "ul" | "ol"; items: string[] }
  | { kind: "h"; text: string };

const BULLET = /^\s*(?:[-*•])\s+(.*)$/;
const NUMBERED = /^\s*\d{1,3}[.)]\s+(.*)$/;
const HEADING = /^\s*#{1,6}\s+(.*)$/;

/** Split text into blocks (pure). */
export function answerBlocks(text: string): AnswerBlock[] {
  const out: AnswerBlock[] = [];
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trimEnd();
    const last = out.at(-1);
    if (!line.trim()) {
      if (last?.kind === "p" && last.lines.length) out.push({ kind: "p", lines: [] });
      continue;
    }
    const b = BULLET.exec(line);
    const n = b ? null : NUMBERED.exec(line);
    const h = b || n ? null : HEADING.exec(line);
    if (b || n) {
      const kind = b ? "ul" : "ol";
      const item = (b ?? n)![1]!;
      if (last?.kind === kind) last.items.push(item);
      else out.push({ kind, items: [item] });
    } else if (h) out.push({ kind: "h", text: h[1]! });
    else if (last?.kind === "p") last.lines.push(line.trim());
    else out.push({ kind: "p", lines: [line.trim()] });
  }
  return out.filter((x) => x.kind !== "p" || x.lines.length > 0);
}
