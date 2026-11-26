// Academorix file contract:
// Purpose: pure rules for the Assistant composer's "@" mention menu and on-device dictation support check.
// Boundary: pure functions only; a mention is inserted as plain text (the chat endpoint takes no mention field).
// Runtime: node --test

/** The record kinds an "@" mention can name. Never an athlete: a child is never named into a prompt by the composer (AI PII rule: by handle only). */
export const MENTION_KINDS = ["team", "session"] as const;
export type MentionKind = (typeof MENTION_KINDS)[number];

export interface MentionQuery {
  /** Index of the "@". */
  start: number;
  /** What was typed after it (may be empty). */
  query: string;
}

/** The "@word" the caret is inside, or null. An "@" must start the text or follow whitespace. */
export function mentionAt(text: string, caret: number): MentionQuery | null {
  const upto = text.slice(0, Math.max(0, Math.min(caret, text.length)));
  const at = upto.lastIndexOf("@");
  if (at < 0) return null;
  if (at > 0 && !/\s/.test(upto[at - 1]!)) return null;
  const query = upto.slice(at + 1);
  if (query.includes("\n") || query.length > 40) return null;
  // Two words are allowed (a first and last name); a third closes the menu.
  if (query.split(/\s+/).length > 2) return null;
  return { start: at, query };
}

/** Replace the "@query" with the record's name and a space; returns the new text and caret. */
export function insertMention(
  text: string,
  mention: MentionQuery,
  caret: number,
  title: string,
): { text: string; caret: number } {
  const before = text.slice(0, mention.start);
  const after = text.slice(caret);
  const inserted = `@${title.trim()} `;
  return { text: `${before}${inserted}${after}`, caret: before.length + inserted.length };
}

/** Keep only the kinds a mention may name, in the order given, capped. */
export function mentionHits<T extends { kind: string }>(hits: readonly T[], max = 6): T[] {
  return hits.filter((h) => (MENTION_KINDS as readonly string[]).includes(h.kind)).slice(0, max);
}

/** Dictation is offered only when the browser can recognise speech on the device itself. */
export function onDeviceSpeech(g: unknown): boolean {
  const w = g as {
    SpeechRecognition?: { prototype?: object };
    webkitSpeechRecognition?: { prototype?: object };
  };
  const ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return !!ctor && !!ctor.prototype && "processLocally" in ctor.prototype;
}
