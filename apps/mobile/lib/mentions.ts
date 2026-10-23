import type { ThreadMemberView } from "@academorix/api";

/*
 * @mention helpers for React Native TextInput. Pure — tested without React.
 *
 * `activeMention(text, cursor)`: the @token at the cursor, if any.
 * `applyMention(text, cursor, member)`: replace the active @token with `@displayName`.
 * `collectMentions(body, members)`: the user ids of members who were @mentioned.
 *
 * An @ in an email is not a mention (preceded by a word character).
 */

/**
 * The @token at the cursor position, or null.
 * Returns the token without the leading "@", and the start/end indices.
 */
export function activeMention(
  text: string,
  cursor: number,
): { token: string; start: number; end: number } | null {
  if (cursor < 0 || cursor > text.length) return null;
  // Scan backward from cursor to find @
  let atPos = -1;
  for (let i = cursor - 1; i >= 0; i--) {
    const ch = text[i];
    if (ch === "@") {
      // Check that @ is not preceded by a word char (email)
      if (i > 0 && /\w/.test(text[i - 1]!)) return null;
      atPos = i;
      break;
    }
    // Stop if we hit whitespace
    if (/\s/.test(ch!)) return null;
  }
  if (atPos < 0) return null;
  // Token starts after @ and ends at cursor
  const token = text.slice(atPos + 1, cursor);
  // Empty or whitespace-only token after @ is not a mention
  if (!token.trim()) return null;
  return { token, start: atPos, end: cursor };
}

/**
 * Replace the active @token at `cursor` with `@displayName ` (trailing space).
 */
export function applyMention(
  text: string,
  cursor: number,
  member: ThreadMemberView,
): { text: string; cursor: number } {
  const active = activeMention(text, cursor);
  if (!active) return { text, cursor };
  const displayName = member.name;
  const insert = `@${displayName} `;
  const newText = text.slice(0, active.start) + insert + text.slice(cursor);
  return { text: newText, cursor: active.start + insert.length };
}

/**
 * The user ids of members whose `@displayName` appears in `body` (exact, case-sensitive).
 * The server takes user ids and drops anyone who is not a thread member or is the sender.
 */
export function collectMentions(body: string, members: readonly ThreadMemberView[]): string[] {
  const ids = members.filter((m) => body.includes(`@${m.name}`)).map((m) => m.userId);
  return [...new Set(ids)];
}
