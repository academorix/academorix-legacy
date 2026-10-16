/*
 * "Can Academorix be reached?" (spec 059 R7, backlog 3D.9). `navigator.onLine` only knows about the
 * network card; a captive portal or a down API still reads "online". The probe asks the API origin
 * itself: ANY HTTP answer (even a 404) means it is reachable, a thrown network error means not.
 * `no-cors` keeps it a plain request with no credentials and no readable body, so it needs no CORS
 * answer and carries no data either way. Nothing is written to disk.
 */

/** The banner shows once the API has been unreachable this long (not on a single blip). */
export const DOWN_AFTER_MS = 10_000;
/** First retry delay while down; doubles up to `BACKOFF_MAX_MS`. */
export const BACKOFF_FIRST_MS = 5_000;
export const BACKOFF_MAX_MS = 60_000;

/** The retry delay after `previous` (5 s → 10 s → 20 s → 40 s → 60 s, then 60 s). */
export function nextBackoff(previous: number): number {
  return Math.min(BACKOFF_MAX_MS, Math.max(BACKOFF_FIRST_MS, previous * 2));
}

export async function reachable(apiOrigin: string, timeoutMs = 6_000): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return false;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    await fetch(apiOrigin, {
      method: "HEAD",
      mode: "no-cors",
      cache: "no-store",
      signal: ctl.signal,
    });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
