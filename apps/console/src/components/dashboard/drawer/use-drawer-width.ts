import { useCallback, useState } from "react";

import { clampWidth, parseWidths, WIDTHS_STORAGE_KEY, withWidth } from "./drawer-model";
import { OVERLAY_WIDTH, type OverlaySize } from "./sizes";

/*
 * The drawer's width, remembered per drawer kind (R1-39). The kind is the caller's name for the
 * drawer ("athlete", "invoice"); drawers without one share their size's memory. Kept in this
 * browser's storage with the other display preferences: it follows the person on a device, and
 * a width that no longer fits the window is clamped when read.
 */

function read(): Record<string, number> {
  try {
    return parseWidths(JSON.parse(window.localStorage.getItem(WIDTHS_STORAGE_KEY) ?? "{}"));
  } catch {
    return {};
  }
}

function write(map: Record<string, number>) {
  try {
    window.localStorage.setItem(WIDTHS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Storage full or blocked: the width still holds for this session.
  }
}

export function drawerKey(kind: string | undefined, size: OverlaySize): string {
  return kind ?? `size-${size}`;
}

export function useDrawerWidth(kind: string | undefined, size: Exclude<OverlaySize, "full">) {
  const key = drawerKey(kind, size);
  const fallback = OVERLAY_WIDTH[size];
  const [stored, setStored] = useState<number | null>(() => read()[key] ?? null);
  const [live, setLive] = useState<number | null>(null);

  // A different drawer reads its own stored width (while rendering; the seen key starts as the
  // stored width does, from the same key).
  const [seenKey, setSeenKey] = useState(key);
  if (seenKey !== key) {
    setSeenKey(key);
    setStored(read()[key] ?? null);
  }

  const viewport = typeof window === "undefined" ? 1440 : window.innerWidth;
  const width = clampWidth(live ?? stored ?? fallback, viewport);

  /** While dragging: not remembered yet. */
  const preview = useCallback((w: number) => setLive(w), []);
  /** On release or a key press: remembered. */
  const commit = useCallback(
    (w: number) => {
      setLive(null);
      setStored(w === fallback ? null : w);
      write(withWidth(read(), key, w, fallback));
    },
    [key, fallback],
  );
  const reset = useCallback(() => commit(fallback), [commit, fallback]);

  return { width, preview, commit, reset, isDragging: live !== null, fallback };
}
