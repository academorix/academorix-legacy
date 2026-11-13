/*
 * Which signed video URL a player should be on. Cloudflare Stream hands out a NEW signed URL on
 * every API read, so a refetch must not restart playback: keep the URL that is playing, and move
 * to the newest one only when playback failed or the current one is about to expire.
 * Pure on purpose (see `clip-url.test.ts`); nothing here logs or stores a URL.
 */

/** How close to expiry the current URL counts as "about to expire". */
export const EXPIRY_MARGIN_MS = 60_000;

export interface SignedUrl {
  url: string;
  /** ISO time the URL stops working; null / undefined = unknown (never treated as expiring). */
  expiresAt?: string | null;
}

/** True when the URL's expiry is known and within the margin (or already past). */
export function expiresSoon(source: SignedUrl, now: number, margin = EXPIRY_MARGIN_MS): boolean {
  if (!source.expiresAt) return false;
  const at = Date.parse(source.expiresAt);
  return Number.isFinite(at) && at - now <= margin;
}

export function pickPlaybackUrl(input: {
  /** What is playing now (null before the first URL). */
  current: SignedUrl | null;
  /** The newest URL the API handed out. */
  incoming: SignedUrl;
  /** Playback of the current URL errored. */
  failed: boolean;
  now: number;
}): SignedUrl {
  const { current, incoming, failed, now } = input;
  if (!current) return incoming;
  if (current.url === incoming.url) return current;
  if (failed) return incoming;
  if (expiresSoon(current, now)) return incoming;
  return current;
}
