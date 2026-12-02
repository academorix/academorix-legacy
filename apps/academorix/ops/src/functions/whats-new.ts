/*
 * Past What's new announcements on Releases (board OpsReleases, ACA-2637 client part). The What's
 * new tours that name a release, newest release first, read from the same Tours list the editor
 * uses. Pure and tested.
 *
 * Still left on ACA-2637 (server reads, box 1 codegen): "Seen by N of M staff", an audience by
 * plan or region, and a publish time with drafts and schedules. The list says only what the tour
 * record holds: its release version and date, its app, its module and roles, and whether it is
 * switched on.
 */

/** The parts of a tour record this list reads (structurally a `PlatformTourRecord`). */
export interface WhatsNewLike {
  id: string;
  kind: string;
  app: string;
  enabled: boolean;
  module: string | null;
  audience: readonly string[];
  release: { number: number; version: string; date: string } | null;
  slides: readonly { text: { en: { title: string } } }[];
}

/** One line of "Past announcements". */
export interface PastAnnouncement<A extends string = string> {
  id: string;
  /** The English title of the first slide, as the Tours list names it; the id when it has none. */
  title: string;
  app: A;
  version: string;
  /** The release date, `YYYY-MM-DD`. */
  date: string;
  enabled: boolean;
  /** Null = every academy; otherwise the module the tour is shown with. */
  module: string | null;
  /** Empty = everyone who can open the surface (presentation only; the server decides access). */
  roles: readonly string[];
}

/** How many past announcements Releases lists before the link to Tours. */
export const PAST_ANNOUNCEMENTS = 5;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Whether `date` is a real calendar day written `YYYY-MM-DD`. */
export function isReleaseDate(date: string): boolean {
  if (!ISO_DATE.test(date)) return false;
  const d = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === date;
}

/**
 * The What's new tours that carry a release with a readable date, newest release date first, then
 * the higher release number, then the id (a stable order for two releases on one day). Story and
 * welcome tours and a What's new without a release are left out.
 */
export function pastAnnouncements<T extends WhatsNewLike>(
  tours: readonly T[],
  limit = PAST_ANNOUNCEMENTS,
): PastAnnouncement<T["app"]>[] {
  const out: PastAnnouncement<T["app"]>[] = [];
  for (const t of tours) {
    if (t.kind !== "whats_new" || !t.release || !isReleaseDate(t.release.date)) continue;
    out.push({
      id: t.id,
      title: t.slides[0]?.text.en.title.trim() || t.id,
      app: t.app,
      version: t.release.version,
      date: t.release.date,
      enabled: t.enabled,
      module: t.module && t.module.trim() ? t.module : null,
      roles: [...t.audience],
    });
  }
  const number = new Map(tours.map((t) => [t.id, t.release?.number ?? 0]));
  return out
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        (number.get(b.id) ?? 0) - (number.get(a.id) ?? 0) ||
        a.id.localeCompare(b.id),
    )
    .slice(0, Math.max(0, limit));
}
