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
  /** Set on an item that comes from a platform record: its words for the viewer's language. */
  text?: { title: string; body: string };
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

/**
 * The release to show this person on `surface`, or null when they have seen it already.
 *
 * `accountCreatedAt` is when the person's account was made (`Me.user.createdAt`, from the
 * server). With no Seen Record yet, a release that shipped before the account existed is not
 * news to them (ACA-2229): a brand-new account's first screen is not a release-notes dialog. The
 * next release, shipped after the account was made, is shown as usual. Absent or unreadable =
 * the old rule (an older payload, a fixture).
 */
export function whatsNewDue(
  surface: WhatsNewSurface,
  seen: SeenMap,
  accountCreatedAt: string | null = null,
  notes: readonly ReleaseNote[] = RELEASE_NOTES,
): ReleaseNote | null {
  const latest = latestRelease(surface, notes);
  if (!latest) return null;
  const record = seen[WHATS_NEW_ID];
  if (latest.release <= (record?.version ?? 0)) return null;
  if (!record && accountCreatedAt) {
    const created = Date.parse(accountCreatedAt);
    // The release day starts at 00:00 UTC; an account made on or after it already had it.
    if (!Number.isNaN(created) && created >= Date.parse(latest.date)) return null;
  }
  return latest;
}
