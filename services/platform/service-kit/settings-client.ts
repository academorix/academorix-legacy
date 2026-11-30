import { buildRegistry, type Registry } from "@academorix/settings";

/*
 * Reading Effective Values from another service (spec 049, Requirement 11).
 *
 *   const s = settingsClient();             // once per service module
 *   const min = await s.value(auth, "security.password.minLength");
 *
 * Per-tenant cache: fresh for FRESH_MS; dropped when `settings-changed` arrives for the tenant
 * (each consuming service declares its own Subscription and calls `invalidate`); while the
 * Settings Service is unavailable the last set is served for up to STALE_MS (10 minutes), then
 * the Registry defaults. Secrets are not read here — `settings.readSecret` is.
 *
 * Wiring in a consuming service (its own subscription; the Topic import is the one allowed
 * cross-service import):
 *
 *   import { settingsChanged } from "../platform/settings/events";
 *   new Subscription(settingsChanged, "<svc>-settings-cache", {
 *     handler: async (e) => settingsCache.invalidate(e.tenantId),
 *   });
 */

export const FRESH_MS = 60_000;
export const STALE_MS = 10 * 60_000;

export interface EffectiveEntryLike {
  key: string;
  value: unknown;
}

export interface SettingsClientOptions {
  /** Fetch the tenant-scope Effective Set for the request's own AuthData. */
  fetch(): Promise<{ version: number; entries: EffectiveEntryLike[] }>;
  /** The Registry (its defaults are the last fallback). */
  registry: Registry;
  now?: () => number;
}

interface Cached {
  values: Map<string, unknown>;
  at: number;
}

export interface SettingsClient {
  /** The Effective Value of `key` for `tenantId` (null = no tenant). */
  value(tenantId: string | null, key: string): Promise<unknown>;
  /** Drop a tenant's cached set (null = a platform value changed: drop every tenant). */
  invalidate(tenantId: string | null): void;
  /** Where the last answer came from (for tests and metrics). */
  lastSource(): "fresh" | "fetched" | "stale" | "defaults";
}

export function createSettingsClient(opts: SettingsClientOptions): SettingsClient {
  const now = opts.now ?? Date.now;
  const cache = new Map<string, Cached>();
  let source: ReturnType<SettingsClient["lastSource"]> = "defaults";
  const keyOf = (t: string | null) => t ?? "-";
  const fallback = (key: string) => {
    source = "defaults";
    return opts.registry[key]?.default ?? null;
  };

  return {
    async value(tenantId, key) {
      const hit = cache.get(keyOf(tenantId));
      if (hit && now() - hit.at < FRESH_MS) {
        source = "fresh";
        return hit.values.has(key) ? hit.values.get(key) : fallback(key);
      }
      try {
        const set = await opts.fetch();
        const values = new Map(set.entries.map((e) => [e.key, e.value]));
        cache.set(keyOf(tenantId), { values, at: now() });
        source = "fetched";
        return values.has(key) ? values.get(key) : fallback(key);
      } catch {
        if (hit && now() - hit.at < STALE_MS) {
          source = "stale";
          return hit.values.has(key) ? hit.values.get(key) : fallback(key);
        }
        return fallback(key);
      }
    },
    invalidate(tenantId) {
      if (tenantId === null) cache.clear();
      else cache.delete(keyOf(tenantId));
    },
    lastSource: () => source,
  };
}

/** The Registry for consumers (pure: the same Definitions Files the Settings Service loads). */
export async function consumerRegistry(): Promise<Registry> {
  const { DEFINITION_FILES } =
    await import("../settings/src/modules/settings/functions/definitions.function");
  return buildRegistry(DEFINITION_FILES);
}
