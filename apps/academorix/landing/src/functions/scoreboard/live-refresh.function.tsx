/**
 * How often the public live scoreboard re-reads the score while the match is on (L-C1). The page
 * (`src/components/scoreboard/live-scoreboard/live-scoreboard.tsx`) POSTs the token from the fragment every interval
 * while the tab is visible and stops at full time (ACA-2952 u5: the token never rides a URL, so the
 * page no longer re-renders on the server). A data refresh, not motion, so it runs under reduced
 * motion too.
 */
export const LIVE_REFRESH_MS = 20_000;

/** How far either side of `LIVE_REFRESH_MS` a viewer's next read may fall (a fraction of it). */
export const LIVE_REFRESH_JITTER = 0.25;

/**
 * The wait before a viewer's next read (ACA-2998 F25). The score is no longer cached per token on the
 * website (the token never rides a URL, so there is no key to cache under), so every viewer reads the
 * API. Spreading each wait over `LIVE_REFRESH_MS` ± 25% keeps viewers who opened the link together (a
 * crowd at the same match) from reading in the same second, which lowers the API's peak without
 * making the score stale: the mean stays 20 seconds. `random` is a seam for tests.
 */
export function nextLiveRefreshMs(random: () => number = Math.random): number {
  const spread = (random() * 2 - 1) * LIVE_REFRESH_JITTER;
  return Math.round(LIVE_REFRESH_MS * (1 + spread));
}
