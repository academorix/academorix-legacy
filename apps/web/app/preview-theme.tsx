"use client";

import { useTheme } from "next-themes";
import { useEffect } from "react";

import { previewThemeFromSearch } from "@/lib/preview-theme";

/** Applies `?theme=light|dark` when the Ops page preview frames this page (lib/preview-theme.ts). */
export function PreviewTheme() {
  const { setTheme } = useTheme();
  useEffect(() => {
    const asked = previewThemeFromSearch(window.location.search, window.self !== window.top);
    if (asked) setTheme(asked);
  }, [setTheme]);
  return null;
}
