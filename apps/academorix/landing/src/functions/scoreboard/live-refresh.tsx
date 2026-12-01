/**
 * How often the public live scoreboard re-reads the score while the match is on (L-C1). The page
 * (`components/scoreboard/live-scoreboard.tsx`) POSTs the token from the fragment every interval
 * while the tab is visible and stops at full time (ACA-2952 u5: the token never rides a URL, so the
 * page no longer re-renders on the server). A data refresh, not motion, so it runs under reduced
 * motion too.
 */
export const LIVE_REFRESH_MS = 20_000;
