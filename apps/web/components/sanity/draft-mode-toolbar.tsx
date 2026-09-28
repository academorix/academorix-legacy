"use client";

import { useDraftModeEnvironment } from "next-sanity/hooks";

/** "Exit preview" pill — only outside the Presentation tool (which has its own controls). */
export function DraftModeToolbar() {
  const environment = useDraftModeEnvironment();
  if (environment !== "live" && environment !== "unknown") return null;
  return (
    <a
      className="fixed end-4 bottom-4 z-50 rounded-(--radius) bg-foreground px-4 py-2 text-sm font-semibold text-background shadow-lg focus:outline-2 focus:outline-offset-2 focus:outline-focus"
      href="/api/draft-mode/disable"
    >
      Exit preview
    </a>
  );
}
