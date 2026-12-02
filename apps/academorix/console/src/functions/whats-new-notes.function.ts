/*
 * The one reader of the "What's new" dialog's list (ACA-757). The list is built in: the release's
 * console highlights from the changelog (`RELEASE_NOTES`, laid over by Ops' platform guides). The
 * Studio's `whatsNewNote` documents are served by `GET /support/whats-new` (flag
 * `console.content.sanity`) through the `useWhatsNewNotes` hook of `@academorix/api/react`; when
 * that answer holds usable notes they are the list, newest first. A malformed note is skipped, an
 * https link is kept and anything else dropped; an error, a pending read or nothing usable left
 * means the built-in list, so the dialog never depends on Sanity.
 *
 * Pure: no React, no I/O.
 */

/** One line of the dialog: worded already, with an optional https link to the full note. */
export interface WhatsNewEntry {
  /** Stable React key. */
  key: string;
  title: string;
  body: string;
  href: string | null;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The entries to show. `served` is a `GET /support/whats-new` answer (`{ notes: [...] }`) or
 * nothing; `builtIn` is what the dialog shows without it. At most `limit` served notes.
 */
export function readWhatsNewNotes(
  builtIn: readonly WhatsNewEntry[],
  served?: unknown,
  limit = 5,
): readonly WhatsNewEntry[] {
  if (typeof served !== "object" || served === null) return builtIn;
  const list = (served as { notes?: unknown }).notes;
  if (!Array.isArray(list)) return builtIn;
  const seen = new Set<string>();
  const notes: { entry: WhatsNewEntry; day: string }[] = [];
  for (const raw of list) {
    if (typeof raw !== "object" || raw === null) continue;
    const n = raw as Record<string, unknown>;
    if (
      typeof n.id !== "string" ||
      typeof n.title !== "string" ||
      typeof n.summary !== "string" ||
      typeof n.publishedAt !== "string" ||
      !n.title.trim() ||
      !n.summary.trim() ||
      !DAY.test(n.publishedAt) ||
      seen.has(n.id)
    )
      continue;
    seen.add(n.id);
    notes.push({
      day: n.publishedAt,
      entry: {
        key: `studio:${n.id}`,
        title: n.title.trim(),
        body: n.summary.trim(),
        href: typeof n.href === "string" && n.href.startsWith("https://") ? n.href : null,
      },
    });
  }
  if (notes.length === 0) return builtIn;
  return notes
    .sort((a, b) => b.day.localeCompare(a.day))
    .slice(0, limit)
    .map((n) => n.entry);
}
