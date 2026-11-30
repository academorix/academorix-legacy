import { useQuery } from "@tanstack/react-query";

import type { SavedClipKind, SavedClipView } from "../coaching/saved-clips";
import { useApi } from "./api-context";
import { useIdempotentWrite } from "./idempotent-write";

/*
 * Saved clips hooks (FA-12a): the member's own list of clips to come back to. Every key sits under
 * "savedClips"; a save or a removal refreshes that root once it settles (settled, not success: an
 * `aborted` write may still have landed). The list is the member's own in their active academy, so
 * nothing here takes a tenant, member or scope: the server reads them from the session.
 *
 * Until a service answers the contract (`../coaching/saved-clips.ts`), the HTTP adapter rejects these calls
 * with `NotAvailableError`, which a screen shows as its failed state; nothing else is needed when the
 * endpoints land.
 */

export const savedClipKeys = {
  all: () => ["savedClips"] as const,
  list: () => ["savedClips", "list"] as const,
};

/** The member's saved clips, newest first. */
export const useSavedClips = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: savedClipKeys.list(),
    queryFn: () => api.listSavedClips(),
    enabled,
  });
};

/** Save a clip (one entry per kind + clip id; saving again is the same entry). */
export const useSaveClip = () => useIdempotentWrite("saveClip", { roots: ["savedClips"] });

/** Remove a saved entry by its own id (a missing entry answers `removed: false`, not an error). */
export const useRemoveSavedClip = () =>
  useIdempotentWrite("removeSavedClip", { roots: ["savedClips"] });

/** Pure: the saved entry for a clip, if the member saved it (drives a Save / Saved toggle). */
export function savedEntryFor(
  items: readonly SavedClipView[] | undefined,
  kind: SavedClipKind,
  clipId: string,
): SavedClipView | null {
  return items?.find((item) => item.kind === kind && item.clipId === clipId) ?? null;
}
