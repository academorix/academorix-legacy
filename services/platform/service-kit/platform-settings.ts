import { consumerRegistry, createSettingsClient, type SettingsClient } from "./settings-client";
import { authAs } from "./synthetic-auth";

/*
 * Platform (Ops) settings read from a service that has no academy and often no caller: a cron, an
 * internal endpoint (owner rule 20 Nov: a policy choice is a setting with a default). Each service
 * makes ONE reader with its own `settings.effectiveInternal` call (Encore wants every `~encore/clients`
 * call inside the service that makes it): `./platform-settings.ts` of that service. The client behind
 * it is lazy, cached for FRESH_MS and served stale for STALE_MS when the Settings Service is down
 * (`settings-client.ts`), the Registry default after that. The read is made with a server-built
 * AuthData (no request input), and an answer outside the allowed bounds falls back to the caller's
 * own default: a bad or unreachable value never loosens a rule.
 */

type FetchSet = () => Promise<{ version: number; entries: { key: string; value: unknown }[] }>;

/** The AuthData a platform read is made with (built here, never from request input). */
export const platformAuth = () => authAs({ tenantID: null, name: "Platform setting" });

/** `value` when it is a whole number inside [min, max], else `fallback` (pure; exported for tests). */
export function boundedInteger(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max
    ? value
    : fallback;
}

/** A reader of platform settings over `fetch` (the service's own `settings.effectiveInternal` call). */
export function platformSettings(fetch: FetchSet) {
  let client: Promise<SettingsClient> | null = null;
  const getClient = () =>
    (client ??= consumerRegistry().then((registry) => createSettingsClient({ registry, fetch })));
  return {
    /** A platform setting that is a whole number, held to its bounds; the default on any doubt. */
    integer: async (
      key: string,
      fallback: number,
      bounds: { min: number; max: number },
    ): Promise<number> => {
      try {
        const value = await (await getClient()).value(null, key);
        return boundedInteger(value, fallback, bounds.min, bounds.max);
      } catch {
        return fallback;
      }
    },
  };
}
