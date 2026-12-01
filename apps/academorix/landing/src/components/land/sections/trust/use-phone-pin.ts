"use client";

import { useState, type Dispatch, type SetStateAction } from "react";

import { useMounted } from "#components/land/util/use-mounted";

/**
 * A map's stored point is open by default on a phone (the popover sits under the map there). Once
 * the page is on the client (never in the server render, so hydration matches) and for each
 * `first` point, the media query is read once and, if it matches, the point is pinned unless the
 * visitor already pinned one. Later resizes change nothing, and a pin the visitor closed stays
 * closed.
 */
export function usePhonePin(
  first: string | null,
  query: string,
  setPinned: Dispatch<SetStateAction<string | null>>,
) {
  const mounted = useMounted();
  const [seededFor, setSeededFor] = useState<string | null | undefined>(undefined);
  if (mounted && seededFor !== first) {
    setSeededFor(first);
    if (first && window.matchMedia(query).matches) setPinned((k) => k ?? first);
  }
}
