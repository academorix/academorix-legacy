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
 * A span may run across lines, so a broken bracket hides nothing either.
 *
 * THE CLEAN-UP, in order:
 *   (a) an academy filler — "[Academy name]", "[Academy Team]", "[Your Academy Team]", "[Club
 *       name]", "[اسم الأكاديمية]", "[Название академии]" — becomes the academy's name, read from
 *       the tenant on the server, never from the request; so does a sign-off filler ("[Your name]",
 *       "[Signature]", "[Sender's name]") on a line of its own in the last three lines;
 *   (b) a line that is only bracketed spans (a bullet, numbering and punctuation aside) is dropped:
 *       an optional line the model left for the person ("[Add any reminders here]", "- [Coach's
 *       name]"). With no academy name, an academy or sign-off filler line goes the same way;
 *   (c) any "[…]" left — in a sentence, "[Update] Training moved to Thursday", or "Welcome to
 *       [Academy name]" with no name to fill — is reported, so the draft is rewritten or refused,
 *       never sent.
 */

import type { BlockInput } from "@academorix/domain";

/** A gap: `[`, anything but a bracket (line breaks included), `]`. */
const GAP = /\[[^[\]]*\]/gu;

/** Every gap in a text, brackets included, in order. */
export function findPlaceholders(text: string): string[] {
  return text.match(GAP) ?? [];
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
 * What a line may keep besides its gaps and still be "only gaps": a leading list number, then
 * nothing but spaces, bullets, punctuation and symbols. A word or another figure keeps the line.
 */
const NOTHING_BUT_MARKS = /^\s*(?:\d{1,3}[.)])?[\s\p{P}\p{S}]*$/u;

export interface CleanedDraft {
  text: string;
  /** Gaps still in the text (brackets included): the draft can't be sent as it is. */
  remaining: string[];
}

/** A safe academy name for a draft: one line, no brackets or markup, at most 80 characters. */
export function draftAcademyName(name: string | null | undefined): string | null {
  const s = (name ?? "")
    .replace(/[[\]{}<>\p{Cc}\p{Cf}]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, 80)
    .trim();
  return s || null;
}

/**
 * Clean one draft text: fill the academy's name into academy and sign-off fillers, drop lines that
 * are only gaps, collapse the blank lines that leaves, and report every gap that remains.
 */
export function cleanDraftText(text: string, o: { academyName: string | null }): CleanedDraft {
  const academy = draftAcademyName(o.academyName);
  const lines = text.split("\n");
  const last = lines.reduce((n, l, i) => (l.trim() ? i : n), -1);
  const out: string[] = [];
  lines.forEach((line, i) => {
    const signOffZone = last - i < SIGN_OFF_LINES;
    const filled = academy
      ? line.replace(GAP, (span) => {
          const inner = span.slice(1, -1).trim();
          if (ACADEMY.test(inner)) return academy;
          if (signOffZone && SIGN_OFF.test(inner) && line.trim() === span) return academy;
          return span;
        })
      : line;
    const rest = filled.replace(GAP, "");
    if (rest !== filled && NOTHING_BUT_MARKS.test(rest)) return;
    out.push(filled);
  });
  const joined = out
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
