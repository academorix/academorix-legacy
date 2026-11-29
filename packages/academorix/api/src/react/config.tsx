import { shownPrice, type Money } from "@academorix/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useRef, type ReactNode } from "react";

import {
  CONFIG_RETRY_MS,
  CONFIG_REVALIDATE_AFTER_MS,
  clientFlags,
  type BootstrapConfig,
  type BootstrapInput,
  type Cached,
  type MemberConfig,
} from "../core/config";
import type { AppEnv, FlagKey, FlagValue } from "../core/flags";
import { useApi } from "./api-context";

/*
 * Remote config hooks (spec 042). Both payloads are TanStack queries under the `config` key:
 *
 *   useBootstrapConfig(input, cached)   public; staleTime 60 s; with nothing to show it retries
 *                                       every 30 s (Requirement 1.6)
 *   useMyConfig(enabled, cached)        signed in; same re-validation
 *   useFlag("studio")                   one effective flag, typed by the catalogue (a key outside
 *                                       FLAG_CATALOGUE does not compile — 8.4)
 *   useConfigForeground(subscribe)      re-validate both after ≥ 5 min in the background (5.4)
 *
 * `cached` seeds the query with the app's Cached Config (shown before the first response, with
 * its stored time so it is immediately stale and re-validated). The http adapter sends the last
 * ETag, so a re-validation of an unchanged payload is a 304. Everything here is display guidance:
 * the API authorises every action (7.4).
 */

export const configKeys = {
  all: ["config"] as const,
  bootstrap: (i: BootstrapInput) =>
    [
      "config",
      "bootstrap",
      i.platform,
      i.version,
      i.hint?.invite ?? null,
      i.hint?.workspace ?? null,
    ] as const,
  member: ["config", "member"] as const,
};

const ConfigEnvContext = createContext<AppEnv>("development");

/** The app's environment, for catalogue defaults when no payload is at hand. */
export function ConfigEnvironment({ env, children }: { env: AppEnv; children: ReactNode }) {
  return <ConfigEnvContext.Provider value={env}>{children}</ConfigEnvContext.Provider>;
}

export const useConfigEnv = () => useContext(ConfigEnvContext);

export function useBootstrapConfig(input: BootstrapInput, cached?: Cached<BootstrapConfig> | null) {
  const api = useApi();
  return useQuery({
    queryKey: configKeys.bootstrap(input),
    queryFn: () => api.bootstrap(input),
    staleTime: 60_000,
    retry: 1,
    refetchOnWindowFocus: false,
    // Nothing fetched yet and the last attempt failed: try again in 30 s (Requirement 1.6).
    refetchInterval: (q) => (q.state.status === "error" ? CONFIG_RETRY_MS : false),
    ...(cached ? { initialData: cached.payload, initialDataUpdatedAt: cached.storedAt } : {}),
  });
}

export function useMyConfig(enabled: boolean, cached?: Cached<MemberConfig> | null) {
  const api = useApi();
  return useQuery({
    queryKey: configKeys.member,
    queryFn: () => api.myConfig(),
    enabled,
    staleTime: 60_000,
    retry: 1,
    refetchOnWindowFocus: false,
    ...(cached ? { initialData: cached.payload, initialDataUpdatedAt: cached.storedAt } : {}),
  });
}

/**
 * Re-read the Member Config now (flags and permissions) and resolve once it has landed: for a
 * screen that was told a flag or permission went away and must not trust its cached copy.
 */
export function useRefreshMemberConfig(): () => Promise<void> {
  const qc = useQueryClient();
  return useCallback(() => qc.invalidateQueries({ queryKey: configKeys.member }), [qc]);
}

/** The member payload already loaded (never fetches; subscribes to updates). */
export function useLoadedMemberConfig(): MemberConfig | undefined {
  const api = useApi();
  return useQuery({
    queryKey: configKeys.member,
    queryFn: () => api.myConfig(),
    enabled: false,
  }).data;
}

/**
 * A catalogue price as the academy shows it to families (settings `tax.display.prices` and
 * `tax.priceEntry`, decided by the server in `payments.prices`): `vat` marks an amount that
 * includes (`incl`) or excludes (`excl`) VAT; null = no VAT applies, shown as stored.
 */
export function usePriceDisplay(): (price: Money) => ReturnType<typeof shownPrice> {
  const prices = useLoadedMemberConfig()?.payments?.prices;
  // Stable while the policy is unchanged (React Query keeps equal data by reference).
  return useCallback((price: Money) => shownPrice(price, prices), [prices]);
}

/** One effective flag: the Member Config's value, else the catalogue default for the app's env. */
export function useFlag<K extends FlagKey>(key: K): FlagValue<K> {
  const env = useConfigEnv();
  const member = useLoadedMemberConfig();
  return clientFlags(env, member?.flags)[key];
}

/**
 * Re-validate both payloads when the app returns to the foreground after at least 5 minutes in
 * the background. `subscribe` reports foreground (true) / background (false) changes: the
 * console passes `visibilitychange`, the mobile app `AppState`.
 */
export function useConfigForeground(
  subscribe: (onChange: (foreground: boolean) => void) => () => void,
  now: () => number = Date.now,
) {
  const qc = useQueryClient();
  const hiddenAt = useRef<number | null>(null);
  useEffect(
    () =>
      subscribe((foreground) => {
        if (!foreground) {
          hiddenAt.current = now();
          return;
        }
        const since = hiddenAt.current;
        hiddenAt.current = null;
        if (since !== null && now() - since >= CONFIG_REVALIDATE_AFTER_MS)
          void qc.invalidateQueries({ queryKey: configKeys.all });
      }),
    [subscribe, qc, now],
  );
}
