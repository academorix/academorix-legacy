import type { configKeys, queryKeys, tenancyKeys } from "@academorix/api/react";
import type { QueryClient } from "@tanstack/react-query";

/*
 * What the check-in station empties from the console's React Query cache when it opens (review N9)
 * and what it must keep (ACA-2239).
 *
 * The station opens by in-app navigation, so the reception board's names and the walk-in results
 * came with it: they go before the station shows anything. The session does not. `me`, the
 * tenancy snapshot and the remote config are what `ConsoleSessionProvider`, `ConsoleTenancy`,
 * `MemberConfigSync` and the route gate read; drop them and the session reports "loading", the
 * station's gate unmounts the page for a spinner, and the remount finds no opening note and
 * signs the member out. None of them holds a person other than the signed-in member.
 *
 * An allow-list, so a new read is emptied by default: add a root here only when the station's
 * own shell (session, tenancy, config) needs it and it holds nobody else's data. The roots are
 * literals, not the key objects, because this module is loaded by `node --test` (which cannot
 * load the api package's .tsx); `satisfies` against the real keys fails typecheck if one changes.
 */
const SESSION_QUERY_ROOTS: ReadonlySet<unknown> = new Set([
  // The signed-in member (`useMe`).
  "me" satisfies (typeof queryKeys.me)[0],
  // The academy's tenancy snapshot (`useTenancy`, `/tenancy/context`): tenant, scopes, grants.
  "tenancy" satisfies (typeof tenancyKeys.snapshot)[0],
  // Bootstrap Config and the Member Config (`useBootstrapConfig`, `useMyConfig`).
  "config" satisfies (typeof configKeys.all)[0],
]);

/** Whether a cached read belongs to the session the station keeps. */
export const isSessionQuery = (q: { queryKey: readonly unknown[] }): boolean =>
  SESSION_QUERY_ROOTS.has(q.queryKey[0]);

const emptiedByStation = (q: { queryKey: readonly unknown[] }): boolean => !isSessionQuery(q);

/**
 * Empties every cached read except the session's. In-flight reads are cancelled first so a late
 * answer cannot land in the emptied cache.
 */
export function emptyStationCache(client: QueryClient): void {
  void client.cancelQueries({ predicate: emptiedByStation }).catch(() => undefined);
  client.removeQueries({ predicate: emptiedByStation });
}
