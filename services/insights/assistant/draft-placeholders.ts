/*
 * Fill-in gaps in an AI message draft (owner screenshot, 27 Nov 2026: a "Family Progress Update"
 * draft shipped "[Add any additional announcements or reminders here]" and "[Your Academy Team]").
 * A draft is what the person sends to families, so it never carries a gap to fill. Pure: the turn
 * loop (agent/turn.ts) cleans every `message_draft` the model shows, asks the model to rewrite one
 * that still has a gap (bounded), then fails the answer with a clear message; `resolveBlocks`
 * (blocks.ts) drops any draft that still has one.
 *
 * THE PATTERN. A placeholder is a square-bracketed span on one line, 1 to 80 characters inside, no
 * bracket inside, whose words are a gap rather than text (case does not matter):
 *   1. an instruction: it starts with add, insert, enter, include, fill, type, write, put, mention,
 *      specify, list, attach, describe, provide, confirm, replace, choose, select, update, optional
 *      or "if" — "[Add any reminders here]", "[INSERT DATE]", "[Optional: kit reminder]";
 *   2. a "your …" or "sender …" filler — "[Your name]", "[Your Academy Team]";
 *   3. filler nouns on their own: one or two of name, date, time, day, venue, location, place,
 *      address, contact, phone, email, link, url, academy, club, team, coach, signature, sender,
 *      amount, price, fee, cost, deadline, event, session, details, number, month, week, year,
 *      title, subject, message
 *      (joined by "and", "or", "&" or "/"), optionally followed by name, date, time, details,
 *      number, address, link or here — "[date]", "[Date and time]", "[Team name]", "[Academy name]";
 *   4. a bare filler — "[…]", "[...]", "[X]", "[XX]", "[TBD]", "[TBC]", "[placeholder]";
 *   5. the same openers in Arabic and Russian (the assistant answers in en / ar / ru) — "[أضف …]",
 *      "[اسم الأكاديمية]", "[Укажите дату]", "[Название академии]".
 * Anything else in brackets is the person's own text and is left alone: "[U12]", "[Team A]",
 * "[Session 2 of 4]", a reference "[1]".
 *
 * THE CLEAN-UP. (a) An academy filler ("[Academy name]", "[Your Academy Team]", and a sign-off line
 * that is only "[Your name]" / "[Signature]" in the last three lines) becomes the academy's name,
 * read from the tenant on the server, never from the request. (b) A line that is only placeholders
 * (bullets and punctuation aside) is dropped: it was an optional line the model left for the person.
 * (c) What is left is reported, so a gap in the middle of a sentence is never sent.
 */

import type { BlockInput } from "@academorix/domain";

const INSTRUCTION =
  /^(?:add|insert|enter|include|fill|type|write|put|mention|specify|list|attach|describe|provide|confirm|replace|choose|select|update|optional|if)\b/iu;
const YOUR = /^(?:your|sender(?:'s)?)\b/iu;
const NOUN =
  "(?:name|date|time|day|venue|location|place|address|contact|phone|email|e-mail|link|url|academy|club|team|coach|signature|sender|amount|price|fee|cost|deadline|event|session|details|number|month|week|year|title|subject|message)";
const QUALIFIER = "(?:name|date|time|details|number|address|link|here)";
const FILLER_NOUNS = new RegExp(
  `^${NOUN}(?:\\s*(?:and|or|&|/)\\s*${NOUN})?(?:\\s+${QUALIFIER})?$`,
  "iu",
);
const BARE = /^(?:…|\.{2,}|x+|tbd|tbc|placeholder|\?+)$/iu;
const OTHER_SCRIPTS =
  /^(?:أضف|أضيفي|أدخل|اكتب|ضع|اذكر|حدد|اسم|تاريخ|التاريخ|وقت|الوقت|مكان|المكان|توقيع|добав|встав|укаж|впиш|напиш|имя|дата|дату|время|место|название|подпись)/iu;

/** The span pattern: `[` + 1–80 characters without a bracket or line break + `]`. */
const SPAN = /\[([^[\]\n]{1,80})\]/gu;

/** Is this text (inside the brackets) a gap to fill? See the header for the exact rules. */
export function isPlaceholder(inner: string): boolean {
  const s = inner.trim();
  if (!s) return false;
  return (
    INSTRUCTION.test(s) ||
    YOUR.test(s) ||
    FILLER_NOUNS.test(s) ||
    BARE.test(s) ||
    OTHER_SCRIPTS.test(s)
  );
}

/** Every placeholder in a text, brackets included, in order. */
export function findPlaceholders(text: string): string[] {
  return [...text.matchAll(SPAN)].filter((m) => isPlaceholder(m[1] ?? "")).map((m) => m[0]);
}

/** An academy filler: "[Academy name]", "[Your academy]", "[Your Academy Team]", "[Club name]". */
const ACADEMY =
  /^(?:(?:your|the)\s+)?(?:academy|club)(?:'s)?(?:\s+name)?(?:\s+team)?$|^(?:اسم\s+)?الأكاديمية$|^(?:название\s+)?академии$/iu;
/** A sign-off filler: only on a line of its own near the end. */
const SIGN_OFF =
  /^(?:your\s+(?:name|team|signature)|sender(?:'s)?\s+name|signature|توقيع|подпись)$/iu;

/** How far from the end a sign-off line may be (a closing line, then the name, then a title). */
const SIGN_OFF_LINES = 3;

/** A line with its placeholders taken out: nothing but bullets, numbering and punctuation? */
const EMPTY_LINE = /^[\s\-–—•*·>#.,;:!?()0-9]*$/u;

export interface CleanedDraft {
  text: string;
  /** Placeholders still in the text (brackets included): the draft can't be sent as it is. */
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
 * are only placeholders, collapse the blank lines that leaves, and report what remains.
 */
export function cleanDraftText(text: string, o: { academyName: string | null }): CleanedDraft {
  const academy = draftAcademyName(o.academyName);
  const lines = text.split("\n");
  const last = lines.reduce((n, l, i) => (l.trim() ? i : n), -1);
  const out: string[] = [];
  lines.forEach((line, i) => {
    const signOffZone = last - i < SIGN_OFF_LINES;
    let filled = line;
    if (academy)
      filled = line.replace(SPAN, (all, inner: string) => {
        const s = inner.trim();
        if (ACADEMY.test(s)) return academy;
        if (signOffZone && SIGN_OFF.test(s) && line.trim() === all) return academy;
        return all;
      });
    const spans = findPlaceholders(filled);
    if (spans.length && EMPTY_LINE.test(spans.reduce((l, p) => l.replace(p, ""), filled))) return;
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
