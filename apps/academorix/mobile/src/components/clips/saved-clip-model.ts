/*
 * Saved clips (FA-12a), the phone's pure side: the shapes the list draws from, newest first, the length
 * label and the state the list shows. The data contract is `packages/academorix/api/src/core/coaching/saved-clips.ts`
 * (no service yet); nothing here reads a server, so the list can be drawn from any source.
 */
export type SavedClipKind = "reel" | "community";

export interface SavedClip {
  id: string;
  kind: SavedClipKind;
  title: string;
  /** ISO time the member saved it. */
  savedAt: string;
  /** Whole seconds, when the source knows it. */
  durationSec: number | null;
  /** False when the source no longer serves the clip (removed, expired, consent withdrawn). */
  available: boolean;
}

/** Newest saved first; equal times keep their given order. */
export function newestFirst(clips: readonly SavedClip[]): SavedClip[] {
  return clips
    .map((clip, index) => ({ clip, index }))
    .sort((a, b) => b.clip.savedAt.localeCompare(a.clip.savedAt) || a.index - b.index)
    .map((x) => x.clip);
}

/** `m:ss` for a length in whole seconds, `null` when there is none (or it is not a positive number). */
export function lengthLabel(seconds: number | null): string | null {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) return null;
  const total = Math.floor(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export type SavedClipsView = "loading" | "error" | "empty" | "list";

/** What the list shows: a failed read with nothing to show is an error; no answer yet is loading. */
export function savedClipsView(input: {
  items: readonly SavedClip[] | undefined;
  isError: boolean;
}): SavedClipsView {
  if (input.items === undefined) return input.isError ? "error" : "loading";
  return input.items.length === 0 ? "empty" : "list";
}

/** A clip that is gone is shown but never opened. */
export const canOpenClip = (clip: SavedClip): boolean => clip.available;
