import type { SiteLocale } from "@academorix/domain";
import { useSyncExternalStore } from "react";

/*
 * The Website editor's shared Assistant state. The Assistant's drafts and scheduled publishing
 * hooks live in `@academorix/api/react` (useSiteAssistantDrafts, useSiteSchedule, …).
 */

// --- the editor's shared Assistant state ----------------------------------------------------------
//
// The docked panel, its toggle (top bar), the section rows' "AI draft" marker and the notices sit
// in different parts of the editor; this small store is what they share. Ids and flags only.

export interface AssistantDockState {
  /** The docked panel is open (no scrim: it sits beside the preview, ui.md "Overlays"). */
  open: boolean;
  /** The panel shows a translation draft into this language, or the chat when null. */
  translation: SiteLocale | null;
  /** The section the next ask is about ("@" in the ask field), or null for the selected one. */
  target: string | null;
  /** Sections still showing an unapproved AI draft (publish leaves them off the website). */
  aiSections: ReadonlySet<string>;
}

let dock: AssistantDockState = {
  open: false,
  translation: null,
  target: null,
  aiSections: new Set(),
};
const listeners = new Set<() => void>();

export function setAssistantDock(next: Partial<AssistantDockState>): void {
  dock = { ...dock, ...next };
  for (const f of listeners) f();
}

const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => listeners.delete(f);
};

export function useAssistantDock(): AssistantDockState {
  return useSyncExternalStore(
    subscribe,
    () => dock,
    () => dock,
  );
}
