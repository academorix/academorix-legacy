import { warn } from "encore.dev/log";

/*
 * One platform-scope setting as a service reads it (HARDCODED-SCAN-PLAN moves 8 and 10): the value
 * an operator set in Ops, with the code's value as the SEED and the FALLBACK. `read` is the
 * service's own `settings.platformValues` call (an Encore call must sit in the service's files);
 * `parse` turns the stored value into the value to use (and falls back to the seed for a stored
 * value outside its rules). Cached a minute per process; the last known value, else the seed, when
 * the Settings Service cannot answer.
 */
export type PlatformValuesReader = (keys: string[]) => Promise<{ values: Record<string, unknown> }>;

const TTL_MS = 60_000;

export function createPlatformValue<T>(
  read: PlatformValuesReader,
  key: string,
  parse: (stored: unknown) => T,
  seed: T,
) {
  let hit: { at: number; value: T } | null = null;
  let pinned: T | undefined;
  return {
    /** Test seam (`encore test` only): pin a value, or `undefined` to read the settings again. */
    pin(v: T | undefined): void {
      pinned = v;
      hit = null;
    },
    async value(now = Date.now()): Promise<T> {
      if (pinned !== undefined) return pinned;
      if (hit && now - hit.at < TTL_MS) return hit.value;
      let value: T;
      try {
        value = parse((await read([key])).values[key]);
      } catch (e) {
        warn("a platform value is unavailable; the last known value or the seed applies", {
          key,
          error: e instanceof Error ? e.message : String(e),
        });
        value = hit?.value ?? seed;
      }
      hit = { at: now, value };
      return value;
    },
  };
}
