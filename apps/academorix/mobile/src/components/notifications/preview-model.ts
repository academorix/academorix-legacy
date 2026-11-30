/*
 * What an inbox row may add to what the server wrote (F44, AGENTS.md PII table). The server keeps a child's
 * name and detail out of safeguarding notifications ("notifications carry no child name or detail") and
 * medical detail out of every notification. The phone adds a child's first name from the family's own
 * children (the pill and the spoken "about ..." line) where the row has an athlete id; that addition is
 * dropped for a safeguarding row, so the app never joins a child to such a notice even if an athlete id
 * rides along. Other categories (a schedule change, a payment, a document request the recipient is
 * entitled to) keep the pill: the inbox is the recipient's own.
 */

const NO_CHILD_CATEGORIES: readonly string[] = ["safeguarding"];

export function previewChildName(
  category: string,
  childName: string | null | undefined,
): string | null {
  if (!childName) return null;
  return NO_CHILD_CATEGORIES.includes(category) ? null : childName;
}
