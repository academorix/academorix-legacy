/**
 * One release on the What's new timeline (`changelogEntry`), in English, Arabic and Russian.
 *
 * Public release notes, written for customers: what changed for them, never how it was built. No
 * ticket or issue numbers, branch or team names, internal tools, servers, regions or real people,
 * and nothing that is not live ("Coming" is never a release). `scripts/__tests__/changelog.test.mjs` guards
 * the rules it can check.
 *
 * Versions are calendar versions of the day a release reached customers: `year.month.day`, and
 * `year.month.day.n` for a later release of the same day (the bare version counts as `.0`).
 */
import type { CopyLocale } from "#functions/i18n/locale.function";
import type { ChangeType, ChangelogEntryDoc } from "#constants/marketing/content/schema/index";
import { entry } from "../rich.constant";

/** What a release says in one language. Each point is one bullet (`**bold**` allowed). */
export interface ReleaseCopy {
  title: string;
  summary: string;
  points: readonly string[];
}

/** What every language of a release shares. */
export interface Release {
  slug: string;
  /** ISO date the release reached customers. */
  date: string;
  /** `YYYY.MM.DD` or `YYYY.MM.DD.n`, the release's date. */
  version: string;
  type: ChangeType;
}

export const VERSION_FORMAT = /^(\d{4})\.(\d{2})\.(\d{2})(?:\.(\d+))?$/;

/** The release's number within its day: `2026.10.25` is 0, `2026.10.25.1` is 1. */
export function releaseOfDay(version: string): number {
  return Number(VERSION_FORMAT.exec(version)?.[4] ?? 0);
}

/** Newest first: by date, then by the release's number within the day. */
export function newestFirst(
  a: Pick<Release, "date" | "version">,
  b: Pick<Release, "date" | "version">,
): number {
  return b.date.localeCompare(a.date) || releaseOfDay(b.version) - releaseOfDay(a.version);
}

const body = (c: ReleaseCopy) => c.points.map((p) => `- ${p}`).join("\n");

export function change(release: Release, copy: Record<CopyLocale, ReleaseCopy>) {
  const { slug, date, version, type } = release;
  const doc = (c: ReleaseCopy) => ({ title: c.title, summary: c.summary, body: body(c) });
  return entry<ChangelogEntryDoc>(
    "changelogEntry",
    slug,
    { date, version, type },
    { en: doc(copy.en), ar: doc(copy.ar), ru: doc(copy.ru) },
  );
}

export type ChangelogEntry = ReturnType<typeof change>;
