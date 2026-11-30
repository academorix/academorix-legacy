// Academorix file contract:
// Purpose: lets an answer about a match ask the match page to jump to a time in the coach's video, without the two knowing each other.
// Boundary: browser memory only; a jump carries a time in milliseconds and nothing else; no jump is offered unless a player is on the page.
// Runtime: browser
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import { useSyncExternalStore } from "react";

type Seek = (tMs: number) => void;

const players = new Set<Seek>();
const watchers = new Set<() => void>();
const notify = () => watchers.forEach((w) => w());

/** A page with a match video registers how to jump in it; the returned function unregisters. */
export function registerVideoPlayer(seek: Seek): () => void {
  players.add(seek);
  notify();
  return () => {
    players.delete(seek);
    notify();
  };
}

/** Whether any player is on the page (an answer offers a jump only then). */
export const hasVideoPlayer = (): boolean => players.size > 0;

/** Jump every registered player to `tMs` (the player clamps it to its own video). */
export function seekVideo(tMs: number): void {
  for (const seek of players) seek(tMs);
}

let currentMs: number | null = null;
const timeWatchers = new Set<() => void>();

/** The player says where it is now (the Add form's "Use 12:40 from the video"). null = no player. */
export function reportVideoTime(tMs: number | null): void {
  if (currentMs === tMs) return;
  currentMs = tMs;
  timeWatchers.forEach((w) => w());
}

/** React: the player's current time in ms, or null when no player is on the page. */
export function useVideoTime(): number | null {
  return useSyncExternalStore(
    (cb) => {
      timeWatchers.add(cb);
      return () => timeWatchers.delete(cb);
    },
    () => currentMs,
    () => null,
  );
}

/** React: re-renders when a player appears or goes. */
export function useHasVideoPlayer(): boolean {
  return useSyncExternalStore(
    (cb) => {
      watchers.add(cb);
      return () => watchers.delete(cb);
    },
    hasVideoPlayer,
    () => false,
  );
}
