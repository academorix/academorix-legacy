/*
 * @mention logic for the message composers (console + mobile). Pure, no React, no I/O. One copy
 * of the rules so the two apps agree on what is a mention:
 *
 * - An `@` opens a mention only at the start of the text or after whitespace, so an address
 *   (`ana@example.com`) never reads as one, in any script.
 * - A mention is written `@` + the member's exact display name, case-sensitive; the server takes
 *   the user ids this returns and drops anyone who is not in the thread.
 * - `collectMentions` matches the longest name at each `@`, so `@John Smith` never also names a
 *   member called `John`, and `@Johnny` never names `John`.
 */

/** A thread member, the minimal shape the mention logic needs. */
export interface MentionMember {
  userId: string;
  name: string;
}

/** The `@token` the cursor is in. `start` is the `@`, `end` is one past the token's last character. */
export interface ActiveMention {
  /** The text after the `@`, as typed, the whole token (also the part after the cursor). */
  token: string;
  /** `token` lower-cased, for filtering a picker. */
  query: string;
  start: number;
  end: number;
}

const WHITESPACE = /\s/;
/** A character that continues a name: any letter, number or combining mark (Arabic included), or `_`. */
const NAME_CHAR = /^[\p{L}\p{N}\p{M}_]/u;

/** An `@` at `index` opens a mention only at the start of the text or after whitespace. */
function opensMention(text: string, index: number): boolean {
  return index === 0 || WHITESPACE.test(text.charAt(index - 1));
}

/**
 * The `@token` around `cursor`, or null: no `@` in the word, the `@` follows a non-space character
 * (an address), the cursor is outside the text, or nothing follows the `@` yet.
 */
export function activeMention(text: string, cursor: number): ActiveMention | null {
  if (!Number.isInteger(cursor) || cursor < 0 || cursor > text.length) return null;
  let start = -1;
  for (let i = cursor - 1; i >= 0; i--) {
    const ch = text.charAt(i);
    if (ch === "@") {
      start = i;
      break;
    }
    if (WHITESPACE.test(ch)) return null;
  }
  if (start < 0 || !opensMention(text, start)) return null;
  let end = start + 1;
  while (end < text.length && !WHITESPACE.test(text.charAt(end))) end++;
  const token = text.slice(start + 1, end);
  if (token === "") return null;
  return { token, query: token.toLowerCase(), start, end };
}

/**
 * Replaces the whole active `@token` with `@Name ` (trailing space) and returns the new text and
 * the cursor after it. Without an active mention the text is returned unchanged.
 */
export function applyMention(
  text: string,
  cursor: number,
  member: MentionMember,
): { text: string; cursor: number } {
  const active = activeMention(text, cursor);
  if (!active) return { text, cursor };
  const insert = `@${member.name} `;
  const before = text.slice(0, active.start);
  return { text: before + insert + text.slice(active.end), cursor: before.length + insert.length };
}

/**
 * The user ids of the members whose `@Name` appears in `text`: exact name (case-sensitive, Unicode
 * normalised), the `@` after whitespace or at the start, the name not continued by a letter or
 * number, longest name first at each `@`. De-duplicated in order of appearance, never the sender.
 * The sender's own name takes part in the matching and is dropped afterwards, so `@Sam Lee` written
 * by Sam Lee never falls back to a member called `Sam`.
 */
export function collectMentions(
  text: string,
  members: readonly MentionMember[],
  senderUserId?: string,
): string[] {
  const body = text.normalize("NFC");
  const named = members
    .filter((m) => m.name.trim() !== "")
    .map((m) => ({ userId: m.userId, name: m.name.normalize("NFC") }))
    .sort((a, b) => b.name.length - a.name.length);
  const found = new Set<string>();
  let i = 0;
  while (i < body.length) {
    if (body.charAt(i) !== "@" || !opensMention(body, i)) {
      i++;
      continue;
    }
    const from = i + 1;
    let longest = 0;
    for (const m of named) {
      if (longest > 0 && m.name.length < longest) break;
      if (!body.startsWith(m.name, from)) continue;
      if (NAME_CHAR.test(body.slice(from + m.name.length))) continue;
      longest = m.name.length;
      found.add(m.userId);
    }
    i = from + longest;
  }
  return [...found].filter((id) => id !== senderUserId);
}
