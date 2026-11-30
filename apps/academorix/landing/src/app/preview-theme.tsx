"use client";

import { useSyncExternalStore } from "react";

import { previewThemeFromSearch, type PreviewTheme } from "@/src/functions/preview-theme.function";

const never = () => () => {};
const read = (): PreviewTheme | null =>
  previewThemeFromSearch(window.location.search, window.self !== window.top);

/**
 * The theme the Ops page preview asks for (`?theme=light|dark` while this page is framed), else
 * null. It is handed to next-themes as `forcedTheme`, which paints it and NEVER writes it to
 * storage (the theme setter would save it as the choice of whoever opens the frame; see
 * src/functions/preview-theme.function.ts). The server snapshot is null, so the markup matches on hydration; the
 * frame then switches once on the client.
 */
export function usePreviewTheme(): PreviewTheme | null {
  return useSyncExternalStore(never, read, () => null);
}
