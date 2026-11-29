"use client";

import { Component, useEffect, type ReactNode } from "react";

import {
  boundaryView,
  guardNextChunkFailures,
  isChunkLoadFailure,
  reloadOnceForChunk,
  type ChunkReloadOutcome,
} from "./index";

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

interface BoundaryState {
  /** The error this boundary caught, boxed so a thrown `null` or `undefined` still counts as caught. */
  caught: { error: unknown } | null;
  /** What the guard did with it; null until `componentDidCatch` has asked. */
  outcome: ChunkReloadOutcome | null;
}

/**
 * Next apps that have no `error.tsx` of their own (docs, sites): wrap the page in the root layout. A
 * chunk that fails while a page renders (`React.lazy`, `next/dynamic`) is caught by Next's built-in
 * boundary and never reaches the window, so this boundary sits nearer: a chunk failure does the one
 * guarded reload and draws nothing meanwhile. Every other error, and a chunk failure the guard will not
 * retry, is thrown again unchanged, so the next boundary up shows the page it always showed. It draws no
 * page of its own.
 */
export class ChunkReloadBoundary extends Component<{ children: ReactNode }, BoundaryState> {
  override state: BoundaryState = { caught: null, outcome: null };

  static getDerivedStateFromError(error: unknown): BoundaryState {
    return { caught: { error }, outcome: null };
  }

  override componentDidCatch(error: unknown): void {
    if (isChunkLoadFailure(error)) this.setState({ outcome: reloadOnceForChunk() });
  }

  override render(): ReactNode {
    const { caught, outcome } = this.state;
    const view = boundaryView(caught, outcome);
    if (caught !== null && view === "rethrow") throw caught.error;
    return view === "wait" ? null : this.props.children;
  }
}
