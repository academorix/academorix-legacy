/*
 * Always dark: the story viewer, the story walkthrough and the full-screen clip player are photo
 * and video screens, so they sit on the night ground in light mode too (cbc6fc6270:docs/plans/
 * mobile-revamp-map-2026-11-16.md section 6, "Story, highlights, live video ... always dark").
 *
 * `AlwaysDark` scopes the dark theme to everything inside it, so theme tokens, HeroUI Native
 * components, icons and the brand illustrations all resolve to their night values whatever the
 * member chose. Chrome that sits straight on a picture (bars, round buttons, chips) uses the fixed
 * ink and chalk tokens instead, so it reads on any photo.
 */
import type { ReactNode } from "react";
import { ScopedTheme, useCSSVariable } from "uniwind";

export function AlwaysDark({ children }: { children: ReactNode }) {
  return <ScopedTheme theme="dark">{children}</ScopedTheme>;
}

/** The chalk colour as a string, for icon glyphs on a picture (the same in both themes). */
export function useChalk(): string {
  const chalk = useCSSVariable("--color-chalk");
  return typeof chalk === "string" ? chalk : "white";
}
