import {
  RETENTION_WINDOW_KEYS,
  RETENTION_WINDOWS,
  retentionDays,
  type RetentionWindowKey,
} from "@academorix/domain";

/*
 * The days of a fixed retention window (`retention.*` platform settings, defaults and bounds in
 * `RETENTION_WINDOWS`, HARDCODED-SCAN-PLAN move 8). A purge, a grace period or an expiry date asks
 * here instead of holding the number.
 *
 * The service passes the way to read the platform values (`settings.platformValues`): Encore
 * attributes a `~encore/clients` call to the service whose code makes it, so a lib module can't hold
 * one. Values are cached 60 s in the process; a value outside the key's bounds, or a read that fails,
 * gives the last good value, else the default: a purge never runs on a number nobody set.
 */

export type PlatformValuesReader = (keys: RetentionWindowKey[]) => Promise<Record<string, unknown>>;

const TTL_MS = 60_000;

export interface RetentionWindowReader {
  (key: RetentionWindowKey): Promise<number>;
  /** Tests (`encore test` only): pin the values, or `null` to read again. */
  setForTest(v: Partial<Record<RetentionWindowKey, number>> | null): void;
}

export type RetentionLog = (message: string, data: Record<string, unknown>) => void;

/** `log` is the service's `warn` from encore.dev/log (passed in so this module runs without the Encore runtime). */
export function retentionWindowReader(
  read: PlatformValuesReader,
  log: RetentionLog,
): RetentionWindowReader {
  let cache: { at: number; days: Record<RetentionWindowKey, number> } | null = null;
  let pinned: Partial<Record<RetentionWindowKey, number>> | null = null;
  const defaults = (): Record<RetentionWindowKey, number> =>
    Object.fromEntries(
      RETENTION_WINDOW_KEYS.map((k) => [k, RETENTION_WINDOWS[k].default]),
    ) as Record<RetentionWindowKey, number>;
  const get = (async (key: RetentionWindowKey): Promise<number> => {
    if (pinned) return pinned[key] ?? RETENTION_WINDOWS[key].default;
    if (!cache || Date.now() - cache.at >= TTL_MS) {
      let days: Record<RetentionWindowKey, number>;
      try {
        const raw = await read([...RETENTION_WINDOW_KEYS]);
        days = Object.fromEntries(
          RETENTION_WINDOW_KEYS.map((k) => [k, retentionDays(k, raw[k])]),
        ) as Record<RetentionWindowKey, number>;
      } catch (e) {
        log("retention windows unavailable; the last known values or the defaults apply", {
          error: e instanceof Error ? e.message : String(e),
        });
        days = cache?.days ?? defaults();
      }
      cache = { at: Date.now(), days };
    }
    return cache.days[key];
  }) as RetentionWindowReader;
  get.setForTest = (v) => {
    pinned = v;
    cache = null;
  };
  return get;
}
