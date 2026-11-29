/**
 * Changelog entries (`changelogEntry`), the What's new timeline and its RSS feed: every release
 * since development began, newest first, one file per month (`./change.ts` has the rules).
 * Written from the repository history at product level, in English, Arabic and Russian.
 */
import { RELEASES_2026_09 } from "./2026-09";
import { RELEASES_2026_10_A } from "./2026-10-a";
import { RELEASES_2026_10_B } from "./2026-10-b";
import { RELEASES_2026_10_C } from "./2026-10-c";
import { RELEASES_2026_11 } from "./2026-11";
import { newestFirst } from "./change";

export const CHANGELOG = [
  ...RELEASES_2026_11,
  ...RELEASES_2026_10_C,
  ...RELEASES_2026_10_B,
  ...RELEASES_2026_10_A,
  ...RELEASES_2026_09,
].sort((a, b) => newestFirst(a.en, b.en));
