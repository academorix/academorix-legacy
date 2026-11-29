import type { Id } from "@academorix/domain";
import { useMutation } from "@tanstack/react-query";

import { endpointKeys } from "../generated/query-keys";
import {
  useFixtureHighlights as useGeneratedFixtureHighlights,
  useHighlightReview as useGeneratedHighlightReview,
} from "../generated/hooks/highlights";
import { useApi } from "./api-context";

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
