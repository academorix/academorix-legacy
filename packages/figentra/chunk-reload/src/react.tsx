"use client";

import { useEffect } from "react";

import { guardNextChunkFailures, isChunkLoadFailure, reloadOnceForChunk } from "./index";

/**
 * Next apps: mount once in the root layout. Listens for chunk failures that reach the window and does
 * the one guarded reload (see `./index`). Draws nothing.
 */
export function ChunkReloadGuard(): null {
  useEffect(() => guardNextChunkFailures(window, reloadOnceForChunk), []);
  return null;
}

/**
 * Next `error.tsx` / `global-error.tsx`: an error caught by a boundary never reaches the window, so the
 * boundary passes its error here. A chunk failure does the one guarded reload; any other error, or a
 * second chunk failure of the session, is left to the boundary's own page.
 */
export function useChunkReloadOnError(error: unknown): void {
  useEffect(() => {
    if (isChunkLoadFailure(error)) reloadOnceForChunk();
  }, [error]);
}
