/*
 * Which videos the console can play (spec 055 §7). The console ships no HLS library: a stream or
 * replay plays only when this browser says it can decode the URL's format natively (HLS `.m3u8`
 * plays natively in Safari only). Anything else shows "Open in the mobile app to watch".
 * No imports: `scripts/*.test.mjs` runs it directly.
 */

const TYPES: Readonly<Record<string, string>> = {
  m3u8: "application/vnd.apple.mpegurl",
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
};

/** The media type a URL's path ends in (query and fragment ignored), or null when unknown. */
export function playbackType(url: string): string | null {
  let path = url;
  try {
    path = new URL(url, "https://example.invalid").pathname;
  } catch {
    /* keep the raw string */
  }
  const ext = /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase();
  return (ext && TYPES[ext]) || null;
}

/** True when `canPlayType` (a `<video>` element's) answers "maybe" or "probably" for the URL. */
export function canPlayNatively(
  url: string | null | undefined,
  canPlayType: (type: string) => string,
): boolean {
  if (!url) return false;
  const type = playbackType(url);
  if (!type) return false;
  if (canPlayType(type) !== "") return true;
  // Some engines name HLS differently.
  return type === TYPES.m3u8 && canPlayType("audio/mpegurl") !== "";
}
