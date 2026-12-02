/**
 * The params of `scoreboardRoute` (`scoreboard-route.tsx`), the `/live` page (L-C1, ACA-1452,
 * ACA-2952 u5).
 */

/** The route's params: the language, and an older link's token in the path. */
export interface ScoreboardRouteParams {
  params: Promise<{ locale?: string; token?: string }>;
}
