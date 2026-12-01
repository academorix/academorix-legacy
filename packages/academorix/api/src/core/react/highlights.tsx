import type { Id } from "@academorix/domain";
import { useMutation, useQuery } from "@tanstack/react-query";

import { endpointKeys } from "../generated/query-keys";
import {
  useFixtureHighlights as useGeneratedFixtureHighlights,
  useHighlightReview as useGeneratedHighlightReview,
} from "../generated/hooks/highlights";
import { useApi } from "./api-context";
import { useIdempotentWrite } from "./idempotent-write";

/*
 * Player highlight reel hooks (video.highlights). Every key sits under "highlights". The screens
 * using them sit behind the flag (the server answers not_found while it is off). The review
 * query is never cached: each open asks for a fresh single-use approval token.
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/highlights.ts` (`pnpm academorix gen hooks`); the
 * review and fixture reads keep their old signatures (an id or undefined) behind a one-line
 * wrapper. A reel write carries an idempotency key and refreshes every "highlights" read.
 * `usePlayHighlight` stays here: its endpoint takes no idempotency key and signs a link per press.
 */

export const highlightKeys = {
  queue: () => endpointKeys.highlights.highlightQueue(),
  review: (id: string) => endpointKeys.highlights.highlightReview(id),
  fixture: (fixtureId: string) => endpointKeys.highlights.fixtureHighlights(fixtureId),
};

export {
  useApproveHighlightMutation as useApproveHighlight,
  useCutMatchHighlightsMutation as useCutMatchHighlights,
  useHighlightQueue,
  useRejectHighlightMutation as useRejectHighlight,
} from "../generated/hooks/highlights";

/** One reel for the coach, with a fresh single-use approval token (never reused from cache). */
export const useHighlightReview = (id: Id<"highlightReel"> | undefined) =>
  useGeneratedHighlightReview(id);

/** Approved reels of a fixture for the caller's persona. */
export const useFixtureHighlights = (fixtureId: Id<"fixture"> | undefined, enabled = true) =>
  useGeneratedFixtureHighlights(fixtureId, enabled);

/** A five-minute signed link per press (not cached: it expires). */
export const usePlayHighlight = () => {
  const api = useApi();
  return useMutation({ mutationFn: (id: Id<"highlightReel">) => api.playHighlight(id) });
};

// --- the season in review reel (L-C1, ACA-1452; `video.seasonReel`) ------------------------------

export const seasonReelKeys = {
  reel: (athleteId: string) => ["seasonReel", athleteId] as const,
};

/**
 * A child's season reel for their family. A child's own records: never cached once unused
 * (`gcTime: 0`), and not_found while the flag is off (hide the entry).
 */
export const useSeasonReel = (athleteId: Id<"athlete"> | null, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: seasonReelKeys.reel(athleteId ?? ""),
    queryFn: () => api.seasonReel(athleteId ?? ""),
    enabled: enabled && Boolean(athleteId),
    gcTime: 0,
    retry: false,
  });
};

/** A guardian agrees (against the words shown) and the reel is made. */
export const useAgreeSeasonReel = () =>
  useIdempotentWrite("agreeSeasonReel", { roots: ["seasonReel"], gcTime: 0 });
/** Make the reel again after a failure. */
export const useRemakeSeasonReel = () =>
  useIdempotentWrite("remakeSeasonReel", { roots: ["seasonReel"], gcTime: 0 });
/** Withdraw the agreement: every reel of the child is deleted. */
export const useWithdrawSeasonReel = () =>
  useIdempotentWrite("withdrawSeasonReel", { roots: ["seasonReel"], gcTime: 0 });
