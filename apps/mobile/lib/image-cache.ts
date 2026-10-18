/**
 * expo-image source with a stable disk-cache key for stored photos (spec 050, row 4.33).
 *
 * Avatars and card photos come back as signed download URLs: the object path stays the same
 * while the signature in the query string changes on every read, so expo-image's default key
 * (the full URL) would miss the disk cache each time. Keying by host + path — the stored
 * object's id — keeps one cached copy per object. `file://` and `data:` URIs (a photo picked
 * on this device, not yet uploaded) need no key.
 */
export function cachedImageSource(uri: string): { uri: string; cacheKey?: string } {
  const key = imageCacheKey(uri);
  return key ? { uri, cacheKey: key } : { uri };
}

/** `host/path` of an http(s) URL, without query or fragment; null for anything else. */
export function imageCacheKey(uri: string): string | null {
  if (!/^https?:\/\//i.test(uri)) return null;
  try {
    const u = new URL(uri);
    return `${u.host}${u.pathname}`;
  } catch {
    return null;
  }
}
