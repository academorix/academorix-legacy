/*
 * Staff invite → several addresses at once (backlog E18). The invite drawer takes one or more
 * email addresses; each becomes one `createStaffInvite` call (the existing endpoint), all with
 * the same role and teams. Pure, so `scripts/invite-emails.test.mjs` can run it.
 */

/** The most addresses one submission may carry (keeps one drawer a short, reviewable list). */
export const MAX_INVITE_ADDRESSES = 20;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface ParsedInviteEmails {
  /** Valid addresses, trimmed, in the order typed, one per person (case-insensitive). */
  emails: string[];
  /** Entries that are not an email address, as typed. */
  invalid: string[];
}

/** Split a typed or pasted list on commas, semicolons, spaces and new lines. */
export function parseInviteEmails(text: string): ParsedInviteEmails {
  const seen = new Set<string>();
  const emails: string[] = [];
  const invalid: string[] = [];
  for (const raw of text.split(/[\s,;]+/)) {
    // A pasted "Name <a@b.co>" keeps the address inside the angle brackets.
    const entry = raw.replace(/^<|>$/g, "").trim();
    if (!entry) continue;
    if (!EMAIL.test(entry)) {
      invalid.push(entry);
      continue;
    }
    const key = entry.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    emails.push(entry);
  }
  return { emails, invalid };
}
