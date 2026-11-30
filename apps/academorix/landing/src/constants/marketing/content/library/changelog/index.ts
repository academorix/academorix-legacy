/**
 * Changelog entries (`changelogEntry`), the What's new timeline and its RSS feed: every release
 * since development began, newest first, one file per month (`./change.constant.ts` has the rules).
 * Written from the repository history at product level, in English, Arabic and Russian.
 */
import { RELEASES_2026_09 } from "./2026-09.constant";
import { RELEASES_2026_10_A } from "./2026-10-a.constant";
import { RELEASES_2026_10_B } from "./2026-10-b.constant";
import { RELEASES_2026_10_C } from "./2026-10-c.constant";
import { RELEASES_2026_11 } from "./2026-11.constant";
import { newestFirst } from "./change.constant";

export const CHANGELOG = [
  ...RELEASES_2026_11,
  ...RELEASES_2026_10_C,
  ...RELEASES_2026_10_B,
  ...RELEASES_2026_10_A,
  ...RELEASES_2026_09,
].sort((a, b) => newestFirst(a.en, b.en));
