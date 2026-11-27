import type { Athlete } from "@academorix/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef } from "react";

import { useApi } from "./api-context";
import { useTenancy } from "./tenancy";

/*
 * The Website editor's two search-as-you-type reads (content contract §2, §5), as hooks:
 *
 *   useSiteGuardianSearch()   guardians found by name in the Families search (the "Ask a guardian"
 *                             dialog): only the households this person may see
 *   useSiteAthleteSearch()    children found by name in the roster read (the picture's "Who is in
 *                             it" tagging)
 *   useSitePictureThumb()     the 5-minute link to one width of a stored picture
 *
 * Both searches answer the picker's `load(query)` contract (the picker debounces 200 ms and drops
 * a stale answer), so each hook returns a stable `search(query)` over the query cache rather than
 * a value: the answers are keyed by (academy from the session, query), kept briefly, never
 * persisted, and a call that supersedes an unfinished one cancels it. The empty query is not a
 * search: it is the unfiltered first list the picker shows when it opens. No endpoint is new
 * (`adminHouseholds`, `adminAthletes`, `siteImagePreviewUrl`); the academy is never a parameter, it
 * only keys the cache (a tenant switch resets the whole cache as well, see `useSwitchTenant`).
 *
 * The roots sit under "admin" like the other console reads, so a guardian or athlete write
 * that refreshes "admin" refreshes these too.
 */

const SEARCH_FRESH_MS = 30_000;
const SEARCH_KEEP_MS = 60_000;
/* The link lives 5 minutes: every read is fresh for 4 and renewed every 4 while mounted. */
const THUMB_FRESH_MS = 4 * 60_000;

export const siteSearchKeys = {
  guardians: (tenantId: string, q: string) =>
    ["admin", "siteSearch", tenantId, "guardians", q] as const,
  athletes: (tenantId: string, q: string) =>
    ["admin", "siteSearch", tenantId, "athletes", q] as const,
};

export const sitePictureThumbKeys = {
  url: (tenantId: string, key: string, width: number) =>
    ["marketing", "site-image-thumb", tenantId, key, width] as const,
};

/** One guardian found by name, with the first child of their household (to name a team, never the child). */
export interface SiteGuardianHit {
  /** The guardian's user id. */
  userId: string;
  name: string;
  /** "Al Mansoori household". */
  household: string;
  /** One of their children, for a role-only team naming. */
  childAthleteId: string | undefined;
}

/** One child found by name, with their teams. */
export interface SiteAthleteHit {
  id: string;
  name: string;
  /** Team names, comma-separated; empty when none. */
  team: string;
  avatar: Athlete["avatar"];
}

/** The last unfinished search of a kind: a newer one cancels it. */
function useSearch<T>(
  kind: "guardians" | "athletes",
  run: (q: string) => Promise<readonly T[]>,
): (query: string) => Promise<readonly T[]> {
  const qc = useQueryClient();
  const tenantId = useTenancy().data?.tenant.id ?? null;
  const last = useRef<readonly unknown[] | null>(null);
  return useCallback(
    async (query: string) => {
      if (!tenantId) return [];
      const q = query.trim();
      const queryKey = siteSearchKeys[kind](tenantId, q);
      if (last.current) void qc.cancelQueries({ queryKey: last.current, exact: true });
      last.current = queryKey;
      return qc.fetchQuery({
        queryKey,
        queryFn: () => run(q),
        staleTime: SEARCH_FRESH_MS,
        gcTime: SEARCH_KEEP_MS,
        retry: false,
        meta: { persist: false },
      });
    },
    [qc, tenantId, kind, run],
  );
}

/** Guardians whose names match (all the first households when empty); stable, for a picker's `load`. */
export function useSiteGuardianSearch(): (query: string) => Promise<readonly SiteGuardianHit[]> {
  const api = useApi();
  const run = useCallback(
    async (q: string) => {
      const page = await api.adminHouseholds(q ? { q } : undefined);
      return page.items.flatMap((h) =>
        h.guardians.map((g) => ({
          userId: g.userId,
          name: g.name,
          household: h.name,
          childAthleteId: h.children[0]?.athleteId,
        })),
      );
    },
    [api],
  );
  return useSearch("guardians", run);
}

/** Children whose names match (the first of the roster when empty); stable, for a picker's `load`. */
export function useSiteAthleteSearch(): (query: string) => Promise<readonly SiteAthleteHit[]> {
  const api = useApi();
  const run = useCallback(
    async (q: string) => {
      const rows = await api.adminAthletes(q ? { q } : {});
      return rows.map((r) => ({
        id: r.athlete.id,
        name: `${r.athlete.firstName} ${r.athlete.lastName}`.trim(),
        team: r.teams.map((x) => x.name).join(", "),
        avatar: r.athlete.avatar ?? null,
      }));
    },
    [api],
  );
  return useSearch("athletes", run);
}

/**
 * A 5-minute link to one width of a stored picture, for the editor's own thumbnails: `data` is the
 * URL, renewed every 4 minutes while mounted (never on focus, never retried), keyed by academy so
 * a link of one academy never shows in another. Pass `null` (or `enabled = false`) to wait.
 */
export function useSitePictureThumb(
  key: string | null | undefined,
  width: 480 | 960 = 480,
  enabled = true,
) {
  const api = useApi();
  const tenantId = useTenancy(enabled && !!key).data?.tenant.id ?? null;
  return useQuery({
    queryKey: sitePictureThumbKeys.url(tenantId ?? "", key ?? "", width),
    queryFn: async () => (await api.siteImagePreviewUrl(key!, width)).url,
    enabled: enabled && !!key && !!tenantId,
    staleTime: THUMB_FRESH_MS,
    gcTime: THUMB_FRESH_MS,
    refetchInterval: THUMB_FRESH_MS,
    refetchOnWindowFocus: false,
    retry: false,
  });
}
