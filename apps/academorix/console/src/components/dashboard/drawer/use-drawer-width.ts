import { useCallback, useState } from "react";

import {
  clampWidth,
  FULL_SCREEN_STORAGE_KEY,
  parseFullScreen,
  parseWidths,
  widthChoiceOf,
  widthChoicesFor,
  widthForChoice,
  WIDTHS_STORAGE_KEY,
  withFullScreen,
  withWidth,
  type DrawerWidthChoice,
} from "./drawer-model";
import { OVERLAY_WIDTH, type OverlaySize } from "./sizes";

/*
 * The drawer's width, remembered per drawer kind (R1-39). The kind is the caller's name for the
 * drawer ("athlete", "invoice"); drawers without one share their size's memory. Kept in this
 * browser's storage with the other display preferences: it follows the person on a device, and
 * a width that no longer fits the window is clamped when read.
 *
 * The head's width menu (ACA-3773) sets the same memory: Narrow, Standard and Wide are widths,
 * Full screen is a flag per kind (the window less 12 px each side), cleared by any width.
 */

function readJson(key: string, empty: string): unknown {
  try {
    return JSON.parse(window.localStorage.getItem(key) ?? empty);
  } catch {
    return null;
  }
}

function read(): Record<string, number> {
  return parseWidths(readJson(WIDTHS_STORAGE_KEY, "{}"));
}

function readFull(): string[] {
  return parseFullScreen(readJson(FULL_SCREEN_STORAGE_KEY, "[]"));
}

function writeJson(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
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
  const [full, setFull] = useState<boolean>(() => readFull().includes(key));
  const [live, setLive] = useState<number | null>(null);

  // A different drawer reads its own stored width (while rendering; the seen key starts as the
  // stored width does, from the same key).
  const [seenKey, setSeenKey] = useState(key);
  if (seenKey !== key) {
    setSeenKey(key);
    setStored(read()[key] ?? null);
    setFull(readFull().includes(key));
  }

  const viewport = typeof window === "undefined" ? 1440 : window.innerWidth;
  const width = clampWidth(live ?? stored ?? fallback, viewport);
  const isFull = full && live === null;

  const setFullScreen = useCallback(
    (on: boolean) => {
      setFull(on);
      writeJson(FULL_SCREEN_STORAGE_KEY, withFullScreen(readFull(), key, on));
    },
    [key],
  );

  /** While dragging: not remembered yet. */
  const preview = useCallback((w: number) => setLive(w), []);
  /** On release, a key press or a width from the menu: remembered, and full screen is off. */
  const commit = useCallback(
    (w: number) => {
      setLive(null);
      setStored(w === fallback ? null : w);
      writeJson(WIDTHS_STORAGE_KEY, withWidth(read(), key, w, fallback));
      setFullScreen(false);
    },
    [key, fallback, setFullScreen],
  );
  const reset = useCallback(() => commit(fallback), [commit, fallback]);

  /** The width menu: a snap width, or full screen. */
  const choose = useCallback(
    (choice: DrawerWidthChoice) => {
      const w = widthForChoice(choice, viewport);
      if (w === null) setFullScreen(true);
      else commit(w);
    },
    [viewport, commit, setFullScreen],
  );

  return {
    width,
    preview,
    commit,
    reset,
    choose,
    isFull,
    choice: widthChoiceOf(width, isFull),
    choices: widthChoicesFor(viewport),
    isDragging: live !== null,
    fallback,
  };
}
