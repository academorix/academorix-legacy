/*
 * @mention helpers for the message composer. Pure functions, no React imports.
 */

/**
 * Member in a message thread, minimal shape for mention logic.
 */
export interface MentionMember {
  userId: string;
  name: string;
}

/**
 * When the caret is inside an @mention token, returns the query text (the part after @)
 * and the start position of the token. Otherwise returns null.
 */
export function activeMention(
  text: string,
  caret: number,
): { query: string; start: number } | null {
  // Find the @ before the caret
  let atPos = -1;
  for (let i = caret - 1; i >= 0; i--) {
    const ch = text[i];
    if (ch === "@") {
      atPos = i;
      break;
    }
    // Stop at whitespace or another @ (only one @ per mention)
    if (/\s/.test(ch) || ch === "@") break;
  }
  if (atPos === -1) return null;

  // The token starts at atPos and ends at the first whitespace or end of text
  let end = atPos + 1;
  while (end < text.length && !/\s/.test(text[end])) {
    end++;
  }

  // Validate: the token must be an @mention (not an email @ in the middle)
  // An @ is a mention if it's at the start or preceded by whitespace
  if (atPos > 0 && !/\s/.test(text[atPos - 1])) {
    return null;
  }

  const query = text.slice(atPos + 1, end).toLowerCase();
  return { query, start: atPos };
}

/**
 * Inserts @Name at the active mention position and returns the new text and caret position.
 */
export function applyMention(
  text: string,
  start: number,
  caret: number,
  member: MentionMember,
): { text: string; caret: number } {
  // Find the end of the token (first whitespace or end)
  let end = start + 1;
  while (end < text.length && !/\s/.test(text[end])) {
    end++;
  }

  // Replace the token with @Name followed by a space
  const before = text.slice(0, start);
  const after = text.slice(end);
  const name = `@${member.name} `;
  const newText = before + name + after;
  const newCaret = before.length + name.length;
  return { text: newText, caret: newCaret };
}

/**
 * Collects the user ids of members whose @Name appears in the text (case-insensitive,
 * de-duplicated, never the sender).
 */
export function collectMentions(
  text: string,
  members: readonly MentionMember[],
  senderUserId?: string,
): string[] {
  const found = new Set<string>();
  const lower = text.toLowerCase();

  for (const member of members) {
    if (senderUserId && member.userId === senderUserId) continue;
    const nameLower = member.name.toLowerCase();
    const fullName = `@${nameLower}`;
    if (lower.includes(fullName)) {
      found.add(member.userId);
    }
  }

  return [...found];
}
