"use client";

/** What `draft-tools.tsx` loads while editing: the visual-editing overlay and the "Exit preview" pill. */
import { VisualEditing } from "next-sanity/visual-editing";

import { DraftModeToolbar } from "./draft-mode-toolbar";

export function DraftOnly() {
  return (
    <>
      <VisualEditing />
      <DraftModeToolbar />
    </>
  );
}
