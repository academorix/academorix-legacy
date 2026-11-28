/*
 * Fill-in gaps in an AI message draft (owner screenshot, 27 Nov 2026: a "Family Progress Update"
 * draft shipped "[Add any additional announcements or reminders here]" and "[Your Academy Team]").
 * A draft is what the person sends to families, so it never carries a gap to fill. Pure: the turn
 * loop (agent/turn.ts) cleans every `message_draft` the model shows, asks the model to rewrite one
 * that still has a gap (at most MAX_DRAFT_REWRITES times), then fails the answer with DRAFT_GAPS;
 * `resolveBlocks` (blocks.ts) drops any draft that still has one.
 *
 * THE RULE (CTO, 27 Nov: "reject or regenerate any output containing [ ... ] placeholders"; the
 * prompt already forbids square brackets in a draft). Every square-bracketed span is a gap, whatever
 * its words or language: "[Child's name]", "[Date TBC]", "[DD/MM]", "[Venue]", "[Update]", "[If wet:
 * indoor hall]". No list of filler words decides it, so no wording, casing or language slips past.
 * Every rule reads the text NFKC-normalised ("［Venue］" is "[Venue]") with every square-bracket
 * lookalike as a bracket: "【】", "⟦⟧", "〔〕", "〖〗", "〘〙", "〚〛", "⁅⁆", "⦋⦌", "⦍⦎", "⦏⦐", "⦗⦘", "⟬⟭", "⸢⸣",
 * "⸤⸥", "⹕⹖", "⹗⹘" and the bracket pieces "⎡⎢⎣" / "⎤⎥⎦". Which ones: every opening or closing
 * character whose Unicode name says SQUARE BRACKET, or that NFKC folds into one, plus the lenticular
 * and tortoise-shell pairs that draw as one. Not the CJK corner brackets "「」" / "『』" (they are
 * quotation marks in Chinese and Japanese, and a draft may quote with them), and not the ceiling and
 * floor signs "⌈⌉" / "⌊⌋" (maths, not a bracket). A span may run across lines, and a broken bracket is
 * a gap too: an "[" never closed or a "]" never opened is reported with the words beside it, so
 * "Hello [name, see you" is not sent.
 *
 * THE TEXT COMES BACK AS WRITTEN. The normalised form is only for matching: "40 m²", "½", "…", "™"
 * and a no-break space before "?" or "!" (French) stay exactly as the model wrote them. Only what was
 * filled or dropped changes.
 *
 * THE CLEAN-UP, in order:
 *   (a) an academy filler — "[Academy name]", "[Academy Team]", "[Your Academy Team]", "[Club
 *       name]", "[اسم الأكاديمية]", "[Название академии]" — becomes the academy's name, read from
 *       the tenant on the server, never from the request; so does a sign-off filler ("[Your name]",
 *       "[Signature]", "[Sender's name]") on a line of its own in the last three lines;
 *   (b) a line that is only bracketed spans (a bullet, numbering and punctuation aside) is dropped:
 *       an optional line the model left for the person ("[Add any reminders here]", "- [Coach's
 *       name]"). With no academy name, an academy or sign-off filler line goes the same way, and a
 *       sign-off left dangling at the end ("Best regards,", "Kind regards,", "Thanks,") goes with it;
 *   (c) any "[…]" or lone bracket left — in a sentence, "[Update] Training moved to Thursday", or
 *       "Welcome to [Academy name]" with no name to fill — is reported, so the draft is rewritten or
 *       refused, never sent.
 */

import type { BlockInput } from "@academorix/domain";

/**
 * Square-bracket lookalikes, mapped to "[" and "]". NFKC already folds the full-width and
 * presentation forms ("［］", "﹇﹈", "﹝﹞", "︹︺", "︻︼", "︗︘") into "[]" or into one of these pairs, so
 * they are listed after normalisation. "⹕⹖" / "⹗⹘" are the square brackets with one or two strokes
 * (U+2E55–2E58); "⎡⎢⎣" / "⎤⎥⎦" are the pieces of a tall square bracket (U+23A1–23A6).
 */
const OPENERS = "【⟦〔〖〘〚⁅⦋⦍⦏⦗⟬⸢⸤⹕⹗⎡⎢⎣";
const CLOSERS = "】⟧〕〗〙〛⁆⦌⦎⦐⦘⟭⸣⸥⹖⹘⎤⎥⎦";
const LOOKALIKE = new RegExp(`[${OPENERS}${CLOSERS}]`, "gu");

/** One piece of a text: a character as the person sees it, as written and in canonical form. */
interface Piece {
  /** As written. */
  o: string;
  /** NFKC, with a lookalike bracket as "[" or "]": what the rules read. */
  c: string;
}

const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/**
 * A line in pieces. NFKC runs per grapheme (a base and its marks together), so every canonical
 * character belongs to exactly one piece of the original and a match maps back to what was written.
 */
function piecesOf(line: string): Piece[] {
  return Array.from(GRAPHEMES.segment(line), ({ segment }) => ({
    o: segment,
    c: segment.normalize("NFKC").replace(LOOKALIKE, (ch) => (OPENERS.includes(ch) ? "[" : "]")),
  }));
}

const written = (ps: readonly Piece[]): string => ps.map((p) => p.o).join("");
const canonical = (ps: readonly Piece[]): string => ps.map((p) => p.c).join("");

/** NFKC, then every square-bracket lookalike as "[" or "]": the form every rule here reads. */
export function canonicalDraftText(text: string): string {
  return text
    .split("\n")
    .map((line) => canonical(piecesOf(line)))
    .join("\n");
}

/** A one-line gap with nothing bracketed inside: the form a filler can take. */
const FILLER_SPAN = /\[[^[\]\n]*\]/gu;

/** How much of the words beside a lone bracket a report carries. */
const ORPHAN_CONTEXT = 40;

/**
 * Every gap in canonical text, in order of where it starts: each outermost "[…]" (nested brackets
 * stay inside it, line breaks too), and each lone bracket with the words beside it on its line (an
 * unclosed "[" with what follows, a stray "]" with what comes before).
 */
function scanGaps(text: string): string[] {
  const found: { at: number; gap: string }[] = [];
  const open: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "[") open.push(i);
    else if (c === "]") {
      const start = open.pop();
      if (start === undefined) {
        const lineStart = text.lastIndexOf("\n", i) + 1;
        const from = Math.max(lineStart, i + 1 - ORPHAN_CONTEXT);
        found.push({ at: i, gap: text.slice(from, i + 1).trimStart() });
      } else if (open.length === 0) found.push({ at: start, gap: text.slice(start, i + 1) });
    }
  }
  for (const start of open) {
    const lineEnd = text.indexOf("\n", start);
    const to = Math.min(lineEnd < 0 ? text.length : lineEnd, start + ORPHAN_CONTEXT);
    found.push({ at: start, gap: text.slice(start, to).trimEnd() });
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.gap);
}

/** Every gap in a text (brackets included, normalised), in order; a lone bracket is one too. */
export function findPlaceholders(text: string): string[] {
  return scanGaps(canonicalDraftText(text));
}

/** A line without its balanced "[…]" spans (outermost, nesting included); unbalanced ones stay. */
function withoutSpans(line: string): string {
  let out = "";
  let depth = 0;
  let pending = "";
  for (const c of line) {
    if (c === "[") {
      if (depth === 0) pending = "";
      depth++;
      pending += c;
    } else if (c === "]" && depth > 0) {
      depth--;
      if (depth > 0) pending += c;
    } else if (depth > 0) pending += c;
    else out += c;
  }
  // An "[" never closed on this line is not a span: it stays, so the line is kept and reported.
  return depth > 0 ? out + pending : out;
}

/** An academy filler: "[Academy name]", "[Your academy]", "[Your Academy Team]", "[Club name]". */
const ACADEMY =
  /^(?:(?:your|the|our)\s+)?(?:academy|club)(?:['’]s)?(?:\s+(?:name|team))*$|^name\s+of\s+(?:the\s+|your\s+)?(?:academy|club)$|^(?:اسم\s+|فريق\s+)?الأكاديمية$|^(?:название\s+|команда\s+)?академии$/iu;
/** A sign-off filler: only on a line of its own near the end. */
const SIGN_OFF =
  /^(?:your\s+(?:name|team|signature)|sender(?:['’]s)?\s+name|signature|توقيع|подпись)$/iu;

/** How far from the end a sign-off line may be (a closing line, then the name, then a title). */
const SIGN_OFF_LINES = 3;

/**
 * A closing that needs a name after it: "Best regards,", "Kind regards", "Yours sincerely,",
 * "مع أطيب التحيات،", "С уважением,". With or without the comma it waits for a name.
 */
const CLOSING =
  /^(?:(?:best|kind|warm|warmest|kindest)\s+regards|regards|best\s+wishes|all\s+the\s+best|(?:yours\s+)?(?:sincerely|faithfully|truly)|with\s+(?:best\s+|kind\s+)?(?:regards|wishes)|cheers|warmly|مع\s+(?:أطيب|خالص)\s+(?:التحيات|التحية)|مع\s+التحية|تحياتنا|تحياتي|с\s+уважением|с\s+наилучшими\s+пожеланиями|cordialement|bien\s+à\s+vous|saludos(?:\s+cordiales)?|atentamente|mit\s+freundlichen\s+grüßen|viele\s+grüße|atenciosamente|saygılarımızla|saygılarımla)\s*[,،]?$/iu;
/** A thank-you is a closing only when a comma says a name follows: "Thanks," but not "Thank you." */
const THANKS_CLOSING =
  /^(?:many\s+thanks|thanks(?:\s+again)?|thank\s+you|with\s+thanks|شكرًا|شكراً|شكرا|спасибо|merci|gracias|danke|obrigad[oa])\s*[,،]$/iu;

const isClosing = (line: string): boolean => {
  const s = line.trim();
  return CLOSING.test(s) || THANKS_CLOSING.test(s);
};

/**
 * What a line may keep besides its gaps and still be "only gaps": a leading list number, then
 * nothing but spaces, bullets, punctuation and symbols (no bracket left). A word or another figure
 * keeps the line.
 */
const NOTHING_BUT_MARKS = /^\s*(?:\d{1,3}[.)])?[\s\p{P}\p{S}]*$/u;
const HAS_BRACKET = /[[\]]/u;

export interface CleanedDraft {
  /** The draft as written, with fillers filled and gap-only lines dropped. */
  text: string;
  /** Gaps still in the text (brackets included, normalised): the draft can't be sent as it is. */
  remaining: string[];
}

/** A safe academy name for a draft: one line, no brackets or markup, at most 80 characters, as written. */
export function draftAcademyName(name: string | null | undefined): string | null {
  const s = piecesOf(name ?? "")
    .map((p) => (/[[\]{}<>]/u.test(p.c) ? " " : p.o))
    .join("")
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, 80)
    .trim();
  return s || null;
}

/**
 * A line with its fillers replaced: `fill` reads each one-line "[…]" in canonical form and answers
 * the words to put in its place, or null to leave it. The pieces it covers are replaced; every other
 * piece stays as written.
 */
function fillLine(
  ps: readonly Piece[],
  fill: (span: string, line: string) => Piece | null,
): readonly Piece[] {
  const line = canonical(ps);
  // Where each piece starts in the canonical line.
  const starts: number[] = [];
  let at = 0;
  for (const p of ps) {
    starts.push(at);
    at += p.c.length;
  }
  const pieceAt = (offset: number): number => {
    let i = 0;
    while (i + 1 < ps.length && (starts[i + 1] ?? Infinity) <= offset) i++;
    return i;
  };
  const out: Piece[] = [];
  let next = 0;
  for (const m of line.matchAll(FILLER_SPAN)) {
    const by = fill(m[0], line);
    if (!by) continue;
    const start = m.index ?? 0;
    const first = pieceAt(start);
    const last = pieceAt(start + m[0].length - 1);
    if (first < next) continue;
    out.push(...ps.slice(next, first), by);
    next = last + 1;
  }
  out.push(...ps.slice(next));
  return out;
}

/**
 * Clean one draft text: fill the academy's name into academy and sign-off fillers, drop lines that
 * are only gaps (and, with no academy name, a closing left dangling at the end), collapse the blank
 * lines that leaves, and report every gap that remains. Matching reads the canonical form; the text
 * comes back as written, changed only where a filler was filled or a line dropped.
 */
export function cleanDraftText(text: string, o: { academyName: string | null }): CleanedDraft {
  const name = draftAcademyName(o.academyName);
  const academy: Piece | null = name ? { o: name, c: canonicalDraftText(name) } : null;
  const lines = text.split("\n").map(piecesOf);
  const last = lines.reduce((n, l, i) => (canonical(l).trim() ? i : n), -1);
  const out: (readonly Piece[])[] = [];
  lines.forEach((line, i) => {
    const signOffZone = last - i < SIGN_OFF_LINES;
    const filled = academy
      ? fillLine(line, (span, whole) => {
          const inner = span.slice(1, -1).trim();
          if (ACADEMY.test(inner)) return academy;
          if (signOffZone && SIGN_OFF.test(inner) && whole.trim() === span) return academy;
          return null;
        })
      : line;
    const read = canonical(filled);
    const rest = withoutSpans(read);
    if (rest !== read && !HAS_BRACKET.test(rest) && NOTHING_BUT_MARKS.test(rest)) return;
    out.push(filled);
  });
  if (!academy) {
    const end = out.reduce((n, l, i) => (canonical(l).trim() ? i : n), -1);
    if (end >= 0 && isClosing(canonical(out[end] ?? []))) out.splice(end);
  }
  const joined = out
    .map(written)
    .join("\n")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
  return { text: joined, remaining: findPlaceholders(joined) };
}

export interface CleanedBlocks {
  blocks: BlockInput[];
  /** Gaps left in any message draft (an emptied title or body counts as its original text). */
  remaining: string[];
}

/** Clean every `message_draft` in the model's blocks; other blocks pass through unchanged. */
export function cleanDraftBlocks(
  blocks: readonly BlockInput[],
  o: { academyName: string | null },
): CleanedBlocks {
  const remaining: string[] = [];
  const out = blocks.map((b) => {
    if (b.kind !== "message_draft") return b;
    const title = cleanDraftText(b.title, o);
    const body = cleanDraftText(b.body, o);
    remaining.push(...title.remaining, ...body.remaining);
    if (!title.text) remaining.push(b.title);
    if (!body.text) remaining.push(b.body);
    return { ...b, title: title.text, body: body.text };
  });
  return { blocks: out, remaining };
}
