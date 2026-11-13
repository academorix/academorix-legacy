import type { Id } from "@academorix/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { HighlightsApi } from "../highlights";
import { newIdempotencyKey } from "../idempotency";
import { useApi } from "./api-context";

/*
 * Player highlight reel hooks (video.highlights). Every key sits under "highlights". The screens
 * using them sit behind the flag (the server answers not_found while it is off). The review
 * query is never cached: each open asks for a fresh single-use approval token.
 */

export const highlightKeys = {
  queue: () => ["highlights", "queue"] as const,
  review: (id: string) => ["highlights", "review", id] as const,
  fixture: (fixtureId: string) => ["highlights", "fixture", fixtureId] as const,
};

/** Reels waiting for the caller's approval (the teams they coach). */
export const useHighlightQueue = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: highlightKeys.queue(),
    queryFn: () => api.highlightQueue(),
    enabled,
  });
};

/** One reel for the coach, with a fresh single-use approval token (never reused from cache). */
export const useHighlightReview = (id: Id<"highlightReel"> | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: highlightKeys.review(id ?? ""),
    queryFn: () => api.highlightReview(id!),
    enabled: !!id,
    gcTime: 0,
    staleTime: 0,
  });
};

/** Approved reels of a fixture for the caller's persona. */
export const useFixtureHighlights = (fixtureId: Id<"fixture"> | undefined, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: highlightKeys.fixture(fixtureId ?? ""),
    queryFn: () => api.fixtureHighlights(fixtureId!),
    enabled: enabled && !!fixtureId,
  });
};

type Keyed<T> = Omit<T, "idempotencyKey"> & { idempotencyKey?: string };
type Input<K extends keyof HighlightsApi> = Parameters<HighlightsApi[K]>[0];

function useHighlightWrite<K extends "cutMatchHighlights" | "approveHighlight" | "rejectHighlight">(
  method: K,
) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Keyed<Input<K>>) =>
      (api[method] as (a: Input<K>) => ReturnType<HighlightsApi[K]>)({
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      } as Input<K>) as Promise<Awaited<ReturnType<HighlightsApi[K]>>>,
    onSettled: () => qc.invalidateQueries({ queryKey: ["highlights"] }),
  });
}

export const useCutMatchHighlights = () => useHighlightWrite("cutMatchHighlights");
/** Share with the family: pass the `approvalToken` from this coach's own review. */
export const useApproveHighlight = () => useHighlightWrite("approveHighlight");
export const useRejectHighlight = () => useHighlightWrite("rejectHighlight");

/** A five-minute signed link per press (not cached: it expires). */
export const usePlayHighlight = () => {
  const api = useApi();
  return useMutation({ mutationFn: (id: Id<"highlightReel">) => api.playHighlight(id) });
};
