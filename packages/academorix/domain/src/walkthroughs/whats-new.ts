import type { SeenMap } from "./model";

/*
 * "What's new" (row 15.49, TASKLIST 5.11): one sheet per release, shown once per person. The
 * notes are written from the release changelog (`docs/releases/v<version>.md`, mirrored on the
 * site at /resources/changelog) — a few highlights per surface, as message keys. Seen state is
 * one record in the Tours Key (`tours.seen`, spec 053) under `WHATS_NEW_ID`, its `version` the
 * release number, so it syncs across devices with the stories and needs no new setting.
 */

export const WHATS_NEW_ID = "whats-new";
export const CHANGELOG_PATH = "/resources/changelog";

export type WhatsNewSurface = "console" | "mobile";

export interface WhatsNewItem {
  title: string;
  body: string;
}

export interface ReleaseNote {
  /** Increases by one per release; the Seen Record's `version`. */
  release: number;
  /** The changelog's version ("1.0.0"). */
  version: string;
  /** ISO date the release shipped. */
  date: string;
  items: Readonly<Record<WhatsNewSurface, readonly WhatsNewItem[]>>;
}

const item = (surface: WhatsNewSurface, key: string): WhatsNewItem => ({
  title: `whatsNew.${surface}.${key}.title`,
  body: `whatsNew.${surface}.${key}.body`,
});

/** Newest last. Add one entry per release, from that release's changelog. */
export const RELEASE_NOTES: readonly ReleaseNote[] = [
  {
    release: 1,
    version: "1.0.0",
    date: "2026-10-19",
    items: {
      console: [
        item("console", "commandCenter"),
        item("console", "people"),
        item("console", "tables"),
      ],
      mobile: [item("mobile", "pickup"), item("mobile", "offline"), item("mobile", "share")],
    },
  },
];

/** The newest release with notes for `surface`, or null. */
export function latestRelease(
  surface: WhatsNewSurface,
  notes: readonly ReleaseNote[] = RELEASE_NOTES,
): ReleaseNote | null {
  let best: ReleaseNote | null = null;
  for (const n of notes)
    if (n.items[surface].length && (!best || n.release > best.release)) best = n;
  return best;
}

/** The release to show this person on `surface`, or null when they have seen it already. */
export function whatsNewDue(
  surface: WhatsNewSurface,
  seen: SeenMap,
  notes: readonly ReleaseNote[] = RELEASE_NOTES,
): ReleaseNote | null {
  const latest = latestRelease(surface, notes);
  return latest && latest.release > (seen[WHATS_NEW_ID]?.version ?? 0) ? latest : null;
}
