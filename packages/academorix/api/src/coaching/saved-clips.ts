/*
 * Saved clips (FA-12a): a member's own list of clips to come back to. THE CONTRACT THE PHONE IS BUILT
 * AGAINST. It is a part of `AcademorixApi` (generated `academorix-client.ts`), exported from the package
 * index, and read through `useSavedClips` / `useSaveClip` / `useRemoveSavedClip`
 * (`react/saved-clips.tsx`). No service implements it yet: its three methods have no endpoint, so the
 * HTTP adapter rejects them with `NotAvailableError` and the phone shows its failed state. When the
 * service lands (Encore, community or video-analysis), it answers these three calls and `gen:contract`
 * picks the endpoints up; the hooks need no change.
 *
 * Rules the service is asked to keep:
 * - the list is the member's own, in their active academy (tenant and member come from the session,
 *   never from the request);
 * - it stores references only: the clip's kind and id, never a URL, a file or a frame; the clip's
 *   title, length and availability are read live from the source, so a removed or consent-withdrawn
 *   clip reads `available: false` here and is never playable;
 * - saving the same clip twice is one entry (idempotent on kind + id); removing a missing entry is
 *   not an error;
 * - a child's clip is listed only while the child's video consent stands (the source decides).
 */
import type { Idempotent } from "../core/idempotency";

/** Where a saved clip comes from: a highlight reel of a player, or a team's community clip. */
export type SavedClipKind = "reel" | "community";

export interface SavedClipView {
  /** The saved entry's id (not the clip's). */
  id: string;
  kind: SavedClipKind;
  /** The clip's own id at its source. */
  clipId: string;
  title: string;
  /** When the member saved it. */
  savedAt: string;
  /** Length in whole seconds, when the source knows it. */
  durationSec: number | null;
  /** False when the source no longer serves the clip (removed, expired, consent withdrawn). */
  available: boolean;
}

export interface SavedClipsApi {
  /** Newest first. */
  listSavedClips(): Promise<{ items: readonly SavedClipView[] }>;
  saveClip(input: Idempotent & { kind: SavedClipKind; clipId: string }): Promise<SavedClipView>;
  removeSavedClip(input: Idempotent & { id: string }): Promise<{ removed: boolean }>;
}
